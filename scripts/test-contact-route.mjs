import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../app/api/contact/route.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
}).outputText;

function createRoute() {
  const saved = new Map();
  const deliveries = [];
  let failDelivery = false;
  const exports = {};
  const mockRequire = (name) => {
    if (name === 'next/server') {
      return { NextResponse: { json: (body, options) => ({ body, status: options?.status ?? 200 }) } };
    }
    if (name === '@/lib/supabase') {
      return {
        getSupabaseServiceClient: () => ({
          from: () => ({
            upsert: async ([submission]) => {
              if (!saved.has(submission.id)) saved.set(submission.id, submission);
              return { error: null };
            },
          }),
        }),
      };
    }
    if (name === '@/lib/crm-lead-intake') {
      return {
        sendContactToCrm: async (submission) => {
          deliveries.push(submission);
          if (failDelivery) throw new Error('CRM unavailable');
        },
      };
    }
    return require(name);
  };
  vm.runInNewContext(compiled, { exports, require: mockRequire, process, console: { error() {} } });
  return { post: exports.POST, saved, deliveries, setFailure: (value) => { failDelivery = value; } };
}

const contact = {
  event_id: '02c72cf0-5195-4e84-9537-6b9f1fb518b3',
  name: ' Test User ',
  phone: '+919876543210',
  email: 'TEST@example.com',
  subject: 'Eligibility',
  message: 'Please explain.',
};
const request = (body) => ({ json: async () => body });

test('reports CRM failure and reuses the saved event on retry', async () => {
  const route = createRoute();
  route.setFailure(true);
  const failure = await route.post(request(contact));
  assert.equal(failure.status, 502);
  assert.equal(failure.body.success, false);
  route.setFailure(false);
  const success = await route.post(request(contact));
  assert.equal(success.status, 200);
  assert.equal(success.body.success, true);
  assert.equal(route.saved.size, 1);
  assert.equal(route.deliveries.length, 2);
  assert.equal(route.deliveries[0].id, contact.event_id);
  assert.equal(route.deliveries[1].id, contact.event_id);
  assert.equal(route.deliveries[1].email, 'test@example.com');
});

test('rejects invalid fields without saving or sending a lead', async () => {
  const route = createRoute();
  const result = await route.post(request({ ...contact, phone: 123 }));
  assert.equal(result.status, 400);
  assert.equal(route.saved.size, 0);
  assert.equal(route.deliveries.length, 0);
});
