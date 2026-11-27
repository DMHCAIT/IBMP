import { createHmac } from 'crypto';

interface ContactSubmission {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string | null;
  message: string;
}

export async function sendContactToCrm(submission: ContactSubmission): Promise<void> {
  const { CRM_BASE_URL, CRM_SOURCE_ID, CRM_SOURCE_API_KEY } = process.env;
  const signingKey = process.env.CRM_INTAKE_SIGNING_KEY || process.env.LEAD_INTAKE_SIGNING_KEY;
  if (!CRM_BASE_URL || !CRM_SOURCE_ID || !CRM_SOURCE_API_KEY || !signingKey) {
    throw new Error('Missing CRM lead intake configuration');
  }

  const body = JSON.stringify({
    event_id: submission.id,
    lead: {
      name: submission.name,
      phone: submission.phone,
      email: submission.email,
      message: submission.subject
        ? `Subject: ${submission.subject}\n\n${submission.message}`
        : submission.message,
    },
  });
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const signature = createHmac('sha256', signingKey)
    .update(`${timestamp}.${body}`)
    .digest('hex');
  const response = await fetch(new URL('/api/webhooks/lead-intake', CRM_BASE_URL), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${CRM_SOURCE_API_KEY}`,
      'x-crm-source': CRM_SOURCE_ID,
      'x-crm-timestamp': timestamp,
      'x-crm-signature': `v1=${signature}`,
    },
    body,
    signal: AbortSignal.timeout(10000),
    redirect: 'error',
  });

  if (!response.ok) {
    throw new Error(`CRM lead intake returned HTTP ${response.status}`);
  }
}
