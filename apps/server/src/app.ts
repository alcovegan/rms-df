import swagger from '@fastify/swagger';
import Fastify, { type FastifyReply, type FastifyRequest, type FastifyServerOptions, LogController } from 'fastify';
import {
  jsonSchemaTransform,
  jsonSchemaTransformObject,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { z } from 'zod';

import { requireAccessDeclarations } from './access-declaration.ts';
import type { ApiError } from './api-errors.ts';
import { morningRoute, type MorningRouteOptions } from './morning/morning-route.ts';
import { targetRoute, type TargetRouteOptions } from './morning/target-route.ts';
import { purchasesRoute, type PurchasesReader } from './purchases/purchases-route.ts';
import { purchasesRecordingRoute, type PurchasesRecordingOptions } from './purchases/recording-route.ts';
import { dishesRoute, type DishesRouteOptions } from './recipes/dishes-route.ts';
import { recipesRoute, type RecipesRouteOptions } from './recipes/recipes-route.ts';
import { preparationsRoute, type PreparationsRouteOptions } from './recipes/preparations-route.ts';
import type { ShiftReader } from './sales/shift-reader.ts';
import { shiftRoute } from './sales/shift-route.ts';
import { reviewRoute, type ReviewRouteOptions, shortagesRoute, type ShortagesRouteOptions } from './shortages/shortages-route.ts';
import { cookingRoute, type CookingRouteOptions } from './stock/cooking-route.ts';
import { correctionsRoute, type CorrectionsRouteOptions } from './stock/corrections-route.ts';
import type { CountReader } from './stock/count-reader.ts';
import { countRecordingRoute, type CountRecordingOptions, countsRoute } from './stock/counts-route.ts';
import { documentRoute, type DocumentRouteOptions } from './stock/document-route.ts';
import { documentsRoute, type DocumentsRouteOptions } from './stock/documents-route.ts';
import { stockRoute } from './stock/stock-route.ts';
import type { StockReader } from './stock/stock-store.ts';
import { structureRecordingRoute, type StructureRecordingOptions, structureRoute, type StructureRouteOptions } from './structure/structure-route.ts';
import { clockRoute } from './system/clock-route.ts';
import { statusRoute, type StatusRouteOptions } from './system/status-route.ts';
import { versionRoute, type VersionRouteOptions } from './system/version-route.ts';
import { shiftsRoute, type ShiftsRouteOptions } from './till/shifts-route.ts';
import { riseReviewRoute, type RiseReviewRouteOptions, toDealWithRoute, type ToDealWithRouteOptions } from './to-deal-with/to-deal-with-route.ts';
import { type FindUser, identifyUsers } from './users/identify-user.ts';
import { sessionRoute, type SessionRouteOptions } from './users/session-route.ts';
import { peopleRoute, type PeopleRouteOptions, usersRoute, type UsersRouteOptions } from './users/users-route.ts';

export interface AppOptions extends StatusRouteOptions, VersionRouteOptions {
  readonly logger?: FastifyServerOptions['logger'];
  /** Without them there is no address of the shifts. */
  readonly shifts?: ShiftsRouteOptions;
  /** Without it there is no address of a single shift. */
  readonly shift?: Pick<ShiftReader, 'readShift'>;
  /** Without it there is no address of the dishes. */
  readonly menu?: DishesRouteOptions;
  /** Without them there are neither addresses of the stock nor of the people who record documents. */
  readonly stock?: StockOptions;
  /** Without them nobody can sign in and nobody can be invited. */
  readonly people?: PeopleOptions;
}

export type PeopleOptions = SessionRouteOptions & PeopleRouteOptions;

export interface StockOptions extends DocumentsRouteOptions, UsersRouteOptions {
  /** TEMPORARY, ticket 18, step C: who somebody is that has only named themselves. */
  readonly findUser: FindUser;
  readonly reader: StockReader;
  /** Without them there are neither addresses of the recipes nor of cookings and corrections. */
  readonly kitchen?: KitchenOptions;
  /** Without them there are no addresses of suppliers and orders. */
  readonly purchases?: PurchasesOptions;
  /** Without them there are no addresses of the stock counts. */
  readonly counts?: CountsOptions;
  /** Without them there are no addresses of the morning screen. */
  readonly morning?: MorningOptions;
  /** Without them there are no addresses of the shortages. */
  readonly shortages?: ShortagesOptions;
  /** Without them there are no addresses of what is to be dealt with today. */
  readonly toDealWith?: ToDealWithOptions;
  /** Without them there are no addresses of the structure of the group. */
  readonly structure?: StructureOptions;
}

export type StructureOptions = StructureRouteOptions & StructureRecordingOptions;

export type ToDealWithOptions = ToDealWithRouteOptions & RiseReviewRouteOptions;

export type ShortagesOptions = ShortagesRouteOptions & ReviewRouteOptions;

export type MorningOptions = MorningRouteOptions & TargetRouteOptions;

export type CountsOptions = CountReader & CountRecordingOptions;

export type KitchenOptions = PreparationsRouteOptions & RecipesRouteOptions & CookingRouteOptions & CorrectionsRouteOptions & DocumentRouteOptions;

export type PurchasesOptions = PurchasesReader & PurchasesRecordingOptions;

export type App = Awaited<ReturnType<typeof buildApp>>;

const FIRST_CLIENT_MISTAKE = 400;
const SERVER_FAILURE = 500;

/** Fastify marks a mistake of the client with a code of its own, from broken JSON to data of a wrong type. */
function answerError(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  const status = error instanceof Error && 'statusCode' in error ? Number(error.statusCode) : SERVER_FAILURE;
  if (status >= FIRST_CLIENT_MISTAKE && status < SERVER_FAILURE) {
    void reply.code(status).send({ error: 'invalid_request' } satisfies ApiError);
    return;
  }
  request.log.error({ err: error }, 'request failed');
  void reply.code(SERVER_FAILURE).send({ error: 'internal_error' } satisfies ApiError);
}

const OPENAPI_VERSION = '3.1.0';
/** The rest of its content is up to the standard. */
const openapiDescriptionSchema = z.looseObject({ openapi: z.string() });

/** The whole HTTP interface without a port and without a database, so tests can call it directly. */
export async function buildApp({ logger = false, readDatabaseTime, version, shifts, shift, menu, stock, people }: AppOptions) {
  // The page asks for the status every few seconds: a line for each request would bury everything else.
  const logController = new LogController({ disableRequestLogging: true });
  const app = Fastify({ logger, logController, frameworkErrors: answerError }).withTypeProvider<ZodTypeProvider>();
  requireAccessDeclarations(app);
  // Before every route, also before those that somebody adds later: whoever forgets about it has a closed one.
  identifyUsers(app, { findSession: people?.findSession, findUser: stock?.findUser });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler(answerError);
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'not_found' } satisfies ApiError));

  await app.register(swagger, {
    openapi: { openapi: OPENAPI_VERSION, info: { title: 'RMS API', version: '0.1.0' } },
    transform: jsonSchemaTransform,
    transformObject: jsonSchemaTransformObject,
  });
  app.get(
    '/api/openapi.json',
    {
      schema: { hide: true, response: { 200: openapiDescriptionSchema } },
      config: { access: { section: 'system', level: 'sees' }, isOpen: true },
    },
    () => ({ openapi: OPENAPI_VERSION, ...app.swagger() }),
  );

  await app.register(statusRoute, { readDatabaseTime });
  await app.register(versionRoute, { version });
  await app.register(clockRoute, { readDatabaseTime });
  if (people) {
    await app.register(sessionRoute, people);
    await app.register(peopleRoute, people);
  }
  if (shifts) await app.register(shiftsRoute, shifts);
  if (shift) await app.register(shiftRoute, shift);
  if (menu) await app.register(dishesRoute, menu);
  if (stock) {
    await app.register(usersRoute, { readUsers: stock.readUsers });
    await app.register(stockRoute, stock.reader);
    const { recordDocument, kitchen, purchases, counts, morning, shortages, toDealWith, structure } = stock;
    await app.register(documentsRoute, { recordDocument });
    if (kitchen) {
      await app.register(preparationsRoute, { readPreparations: kitchen.readPreparations });
      await app.register(recipesRoute, { recordRecipe: kitchen.recordRecipe });
      await app.register(cookingRoute, { recordCooking: kitchen.recordCooking });
      await app.register(correctionsRoute, { correctPrices: kitchen.correctPrices });
      await app.register(documentRoute, { readDocument: kitchen.readDocument });
    }
    if (purchases) {
      await app.register(purchasesRoute, purchases);
      const { recordAgreedPrice, recordOrder } = purchases;
      await app.register(purchasesRecordingRoute, { recordAgreedPrice, recordOrder });
    }
    if (counts) {
      await app.register(countsRoute, counts);
      await app.register(countRecordingRoute, { recordCount: counts.recordCount });
    }
    if (morning) {
      await app.register(morningRoute, morning);
      await app.register(targetRoute, { recordTarget: morning.recordTarget });
    }
    if (shortages) {
      await app.register(shortagesRoute, shortages);
      await app.register(reviewRoute, { recordReview: shortages.recordReview });
    }
    if (toDealWith) {
      await app.register(toDealWithRoute, toDealWith);
      await app.register(riseReviewRoute, { recordRiseReview: toDealWith.recordRiseReview });
    }
    if (structure) {
      const { readStructure, addToStructure, correctStructure } = structure;
      await app.register(structureRoute, { readStructure });
      await app.register(structureRecordingRoute, { addToStructure, correctStructure });
    }
  }
  return app;
}
