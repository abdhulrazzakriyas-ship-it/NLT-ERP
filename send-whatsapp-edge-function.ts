// Supabase Edge Function: send-whatsapp
// Deploy in Supabase Dashboard -> Edge Functions -> Create Function named "send-whatsapp"
// Required Supabase Secrets:
//   WHATSAPP_TOKEN            = Your Meta WhatsApp Cloud API Permanent Access Token
//   WHATSAPP_PHONE_NUMBER_ID  = Your Meta WhatsApp Phone Number ID

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Missing Authorization header' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const waToken = Deno.env.get('WHATSAPP_TOKEN') ?? '';
    const waPhoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID') ?? '';

    if (!waToken || !waPhoneId) {
      return new Response(
        JSON.stringify({ error: 'WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID secret is not set in Supabase.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const sb = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: userErr } = await sb.auth.getUser();
    if (userErr || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized user' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { to, message_type, message_body, recipient_name } = await req.json();
    const cleanPhone = String(to || '').replace(/[^0-9]/g, '');
    if (!cleanPhone || !message_body) {
      return new Response(JSON.stringify({ error: 'Phone number and message_body are required.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Call Meta WhatsApp Cloud API
    const metaRes = await fetch(`https://graph.facebook.com/v20.0/${waPhoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${waToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'text',
        text: { preview_url: false, body: String(message_body) },
      }),
    });

    const metaJson = await metaRes.json();
    const ok = metaRes.ok;

    // Log message in ERP whatsapp_message_logs table
    await sb.from('whatsapp_message_logs').insert({
      recipient_name: recipient_name || null,
      recipient_phone: cleanPhone,
      channel_mode: 'business_api',
      message_type: message_type || 'general',
      message_body: String(message_body),
      delivery_status: ok ? 'sent' : 'failed',
      sent_by: user.id,
    });

    if (!ok) {
      return new Response(
        JSON.stringify({ error: metaJson?.error?.message || 'Meta WhatsApp API error', details: metaJson }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ success: true, data: metaJson }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err.message || 'Unexpected error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
