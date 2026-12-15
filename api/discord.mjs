import { createPublicKey, verify } from 'node:crypto';

function reply(content, privateReply = false) {
  return Response.json({
    type: 4,
    data: {
      content,
      allowed_mentions: { parse: [] },
      ...(privateReply ? { flags: 64 } : {}),
    },
  });
}

async function handleMemory(interaction) {
  const userId = interaction.member?.user?.id ?? interaction.user?.id;
  if (!userId) return reply('Discord hat keine Nutzer-ID übermittelt.', true);

  const command = interaction.data.name;
  const option = command === 'merken' ? 'notiz' : 'suche';
  const text = interaction.data.options?.find(item => item.name === option)?.value?.trim();
  if (!text || text.length > 2000) {
    return reply('Gib einen Text mit 1 bis 2000 Zeichen ein.', true);
  }

  const url = new URL('/rest/v1/jarvis_memories', process.env.SUPABASE_URL);
  const apiKey = process.env.SUPABASE_SECRET_KEY;

  if (command === 'merken') {
    url.searchParams.set('on_conflict', 'id');
    const result = await fetch(url, {
      method: 'POST',
      headers: {
        apikey: apiKey,
        'Content-Type': 'application/json',
        Prefer: 'resolution=ignore-duplicates,return=minimal',
      },
      body: JSON.stringify({
        id: interaction.id.padStart(32, '0'),
        discord_user_id: userId,
        note: text,
      }),
      signal: AbortSignal.timeout(2000),
    });
    if (!result.ok) throw new Error('Supabase POST: ' + result.status);
    return reply('Gespeichert.', true);
  }

  url.searchParams.set('select', 'note');
  url.searchParams.set('discord_user_id', 'eq.' + userId);
  url.searchParams.set('note', 'ilike.*' + text + '*');
  url.searchParams.set('order', 'created_at.desc,id.desc');
  url.searchParams.set('limit', '1');

  const result = await fetch(url, {
    headers: { apikey: apiKey },
    signal: AbortSignal.timeout(2000),
  });
  if (!result.ok) throw new Error('Supabase GET: ' + result.status);
  const [match] = await result.json();
  return reply(match?.note ?? 'Dazu habe ich keine Notiz gefunden.', true);
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405 });
    }

    const publicKeyHex = process.env.DISCORD_PUBLIC_KEY ?? '';
    if (!/^[0-9a-f]{64}$/i.test(publicKeyHex)) {
      return new Response('Discord public key is missing or invalid', { status: 503 });
    }

    const signature = request.headers.get('x-signature-ed25519') ?? '';
    const timestamp = request.headers.get('x-signature-timestamp') ?? '';
    if (!/^[0-9a-f]{128}$/i.test(signature) || !timestamp) {
      return new Response('Invalid signature', { status: 401 });
    }

    const body = Buffer.from(await request.arrayBuffer());
    const publicKey = createPublicKey({
      key: Buffer.from('302a300506032b6570032100' + publicKeyHex, 'hex'),
      format: 'der',
      type: 'spki',
    });

    const signedData = Buffer.concat([Buffer.from(timestamp), body]);
    if (!verify(null, signedData, publicKey, Buffer.from(signature, 'hex'))) {
      return new Response('Invalid signature', { status: 401 });
    }

    const interaction = JSON.parse(body.toString('utf8'));
    if (interaction.type === 1) return Response.json({ type: 1 });

    const command = interaction.data?.name;
    if (interaction.type === 2 && command === 'ping') return reply('Pong!');

    if (interaction.type === 2 && ['merken', 'fragen'].includes(command)) {
      try {
        return await handleMemory(interaction);
      } catch (error) {
        console.error('Jarvis memory error:', error.message);
        return reply('Ich konnte gerade nicht auf meine Notizen zugreifen.', true);
      }
    }

    return new Response('Unknown interaction', { status: 400 });
  },
};
