import { randomUUID } from 'node:crypto';

import { Refusal } from './refusal.ts';

const NO_FREE_PLACE =
  'License enhancement is required: no connections available for module 28008806';
const WRONG_TOKEN = 'Token is expired or invalid';

interface Place {
  readonly token: string;
  readonly requestId: string | undefined;
  readonly expiresAt: number;
}

export interface PlaceRules {
  readonly licensePlaces: number;
  readonly tokenLifetimeSeconds: number;
}

/** Every token takes one place of the licence until a logout or until it expires. */
export class LicencePlaces {
  #places: readonly Place[] = [];

  take(requestId: string | undefined, { licensePlaces, tokenLifetimeSeconds }: PlaceRules): string {
    this.#freeExpired();
    const own = requestId === undefined ? undefined : this.#places.find((place) => place.requestId === requestId);
    if (own) return own.token;
    if (this.#places.length >= licensePlaces) throw new Refusal(403, NO_FREE_PLACE);
    const token = randomUUID();
    this.#places = [...this.#places, { token, requestId, expiresAt: Date.now() + tokenLifetimeSeconds * 1_000 }];
    return token;
  }

  check(token: string | undefined): void {
    this.#freeExpired();
    if (!this.#places.some((place) => place.token === token)) throw new Refusal(401, WRONG_TOKEN);
  }

  free(token: string | undefined): void {
    this.check(token);
    this.#places = this.#places.filter((place) => place.token !== token);
  }

  #freeExpired(): void {
    this.#places = this.#places.filter(({ expiresAt }) => expiresAt > Date.now());
  }
}
