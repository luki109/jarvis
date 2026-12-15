import { createPublicKey, verify } from 'node:crypto';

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
    if (interaction.type === 1) {
      return Response.json({ type: 1 });
    }

    if (interaction.type === 2 && interaction.data?.name === 'ping') {
      return Response.json({ type: 4, data: { content: 'Pong!' } });
    }

    return new Response('Unknown interaction', { status: 400 });
  },
};
