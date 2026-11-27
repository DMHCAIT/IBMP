import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseServiceClient } from '@/lib/supabase';
import { sendContactToCrm } from '@/lib/crm-lead-intake';
import { promises as fs } from 'fs';
import path from 'path';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { name, email, phone, subject, message, event_id } = body;

    if (
      typeof name !== 'string' || !name.trim() ||
      typeof email !== 'string' || !email.trim() ||
      typeof phone !== 'string' || !phone.trim() ||
      typeof message !== 'string' || !message.trim() ||
      (subject != null && typeof subject !== 'string') ||
      (event_id != null && (typeof event_id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(event_id)))
    ) {
      return NextResponse.json(
        { success: false, message: 'Please provide valid contact details.' },
        { status: 400 }
      );
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
      return NextResponse.json(
        { success: false, message: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    const submission = {
      id: event_id || randomUUID(),
      name: name.trim(),
      email: email.trim().toLowerCase(),
      phone: phone.trim(),
      subject: subject?.trim() || null,
      message: message.trim(),
      created_at: new Date().toISOString(),
    };

    let savedToDb = false;
    try {
      const db = getSupabaseServiceClient();
      const { error } = await db.from('contact_submissions').upsert([submission], {
        onConflict: 'id',
        ignoreDuplicates: true,
      });
      if (!error) {
        savedToDb = true;
      } else {
        console.error('[Contact API] Supabase insert error:', error.message);
      }
    } catch (dbErr) {
      console.error('[Contact API] Supabase exception:', dbErr);
    }

    if (!savedToDb) {
      try {
        const filePath = path.join(process.cwd(), 'data', 'contact-submissions.json');
        let existing: typeof submission[] = [];
        try {
          const raw = await fs.readFile(filePath, 'utf-8');
          existing = JSON.parse(raw);
          if (!Array.isArray(existing)) throw new Error('Invalid contact submissions file');
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
        }
        if (!existing.some((item) => item.id === submission.id)) {
          existing.push(submission);
          await fs.writeFile(filePath, JSON.stringify(existing, null, 2), 'utf-8');
        }
      } catch (fileErr) {
        console.error('[Contact API] File fallback failed:', fileErr);
      }
    }

    try {
      await sendContactToCrm(submission);
    } catch (err) {
      console.error('[Contact API] CRM delivery failed:', err);
      return NextResponse.json(
        { success: false, message: 'Your message could not be sent. Please try again.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: 'Thank you! Your message has been received and will be processed shortly.',
    });
  } catch (err) {
    console.error('[Contact API] Unexpected error:', err);
    return NextResponse.json(
      { success: false, message: 'An unexpected error occurred. Please try again.' },
      { status: 500 }
    );
  }
}
