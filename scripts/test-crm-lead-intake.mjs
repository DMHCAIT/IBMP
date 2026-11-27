import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { sendContactToCrm } from '../lib/crm-lead-intake.ts';

const config = {
  CRM_BASE_URL: 'https://crm.example.com',
  CRM_SOURCE_ID: 'source-id',
  CRM_SOURCE_API_KEY: 'test-api-key',
  CRM_INTAKE_SIGNING_KEY: 'test-signing-key',
};
const submission = {
  id: '02c72cf0-5195-4e84-9537-6b9f1fb518b3',
  name: 'Test User',
  phone: '+919876543210',
  email: 'test@example.com',
  subject: 'Eligibility',
  message: 'Please explain.',
};

test('signs the exact JSON body and sends the required headers', async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  Object.assign(process.env, config);
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url.href, 'https://crm.example.com/api/webhooks/lead-intake');
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'error');
      assert.equal(options.headers.Authorization, 'Bearer test-api-key');
      assert.equal(options.headers['x-crm-source'], 'source-id');
      assert.match(options.headers['x-crm-timestamp'], /^\d+$/);
      assert.ok(Math.abs(Date.now() / 1000 - Number(options.headers['x-crm-timestamp'])) < 5);
      const signature = createHmac('sha256', config.CRM_INTAKE_SIGNING_KEY)
        .update(`${options.headers['x-crm-timestamp']}.${options.body}`)
        .digest('hex');
      assert.equal(options.headers['x-crm-signature'], `v1=${signature}`);
      assert.deepEqual(JSON.parse(options.body), {
        event_id: submission.id,
        lead: {
          name: submission.name,
          phone: submission.phone,
          email: submission.email,
          message: 'Subject: Eligibility\n\nPlease explain.',
        },
      });
      return new Response(null, { status: 201 });
    };
    await sendContactToCrm(submission);
  } finally {
    globalThis.fetch = originalFetch;
    process.env = originalEnv;
  }
});

test('reports missing configuration and CRM failures', async () => {
  const originalFetch = globalThis.fetch;
  const originalEnv = { ...process.env };
  Object.assign(process.env, config);
  try {
    delete process.env.CRM_INTAKE_SIGNING_KEY;
    delete process.env.LEAD_INTAKE_SIGNING_KEY;
    await assert.rejects(sendContactToCrm(submission), /Missing CRM/);
    process.env.LEAD_INTAKE_SIGNING_KEY = config.CRM_INTAKE_SIGNING_KEY;
    globalThis.fetch = async (_url, options) => {
      const signature = createHmac('sha256', config.CRM_INTAKE_SIGNING_KEY)
        .update(`${options.headers['x-crm-timestamp']}.${options.body}`)
        .digest('hex');
      assert.equal(options.headers['x-crm-signature'], `v1=${signature}`);
      return new Response(null, { status: 401 });
    };
    await assert.rejects(sendContactToCrm({ ...submission, subject: null }), /HTTP 401/);
  } finally {
    globalThis.fetch = originalFetch;
    process.env = originalEnv;
  }
});
