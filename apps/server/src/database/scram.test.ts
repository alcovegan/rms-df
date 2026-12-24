import { createHash, createHmac } from 'node:crypto';

import { expect, test } from 'vitest';

import { createScramVerifier } from './scram.ts';

/** The example of RFC 7677: the client knows the password "pencil", the server only the verifier. */
const EXAMPLE = {
  password: 'pencil',
  salt: 'W22ZaJ0SNY7soEsUEjb6gQ==',
  messages: [
    'n=user,r=rOprNGfwEbeRWgbNEkqO',
    'r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0,s=W22ZaJ0SNY7soEsUEjb6gQ==,i=4096',
    'c=biws,r=rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0',
  ].join(','),
  proof: 'dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=',
  signature: '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=',
};

const VERIFIER = /^SCRAM-SHA-256\$(?<iterations>\d+):(?<salt>[^$]+)\$(?<storedKey>[^:]+):(?<serverKey>.+)$/;

test('the verifier fits the example of the standard', () => {
  const verifier = createScramVerifier(EXAMPLE.password, Buffer.from(EXAMPLE.salt, 'base64'));
  const { iterations, salt, storedKey = '', serverKey = '' } = VERIFIER.exec(verifier)?.groups ?? {};

  expect([iterations, salt]).toEqual(['4096', EXAMPLE.salt]);
  // The server proves that it knows the verifier.
  const serverSignature = createHmac('sha256', Buffer.from(serverKey, 'base64')).update(EXAMPLE.messages).digest('base64');
  expect(serverSignature).toBe(EXAMPLE.signature);
  // The client proves that it knows the password.
  const clientSignature = createHmac('sha256', Buffer.from(storedKey, 'base64')).update(EXAMPLE.messages).digest();
  const clientKey = Buffer.from(EXAMPLE.proof, 'base64').map((byte, index) => byte ^ (clientSignature[index] ?? 0));
  expect(createHash('sha256').update(clientKey).digest('base64')).toBe(storedKey);
});

test('the password cannot be read in it, and every one has a salt of its own', () => {
  const verifiers = [createScramVerifier('open sesame'), createScramVerifier('open sesame')];

  expect(verifiers.join()).not.toMatch(/sesame/);
  expect(new Set(verifiers).size).toBe(2);
});
