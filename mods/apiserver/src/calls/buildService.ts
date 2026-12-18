/**
 * Copyright (C) 2025 by Fonoster Inc (https://fonoster.com)
 * http://github.com/fonoster/fonoster
 *
 * This file is part of Fonoster
 *
 * Licensed under the MIT License (the "License");
 * you may not use this file except in compliance with
 * the License. You may obtain a copy of the License at
 *
 *    https://opensource.org/licenses/MIT
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { AuthzClient } from "@fonoster/authz";
import { Roomr, Sessions } from "@fonoster/common";
import { getLogger } from "@fonoster/logger";
import { connect, KV, NatsConnection } from "nats";
import { prisma } from "../core/db";
import { routrNumbers } from "../core/routrConfig";
import {
  AUTHZ_SERVICE_ENABLED,
  AUTHZ_SERVICE_HOST,
  AUTHZ_SERVICE_PORT,
  NATS,
  NATS_CONNECTION
} from "../envs";
import {
  createFetchCallsFromIndex,
  createFetchSingleCallFromIndex,
  RecordsDb
} from "../records";
import { AdmitCall, createCall } from "./createCall";
import { createCallPublisher } from "./createCallPublisher";
import { createIsWorkspaceNumber } from "./createIsWorkspaceNumber";
import { createLiveCalls } from "./createLiveCalls";
import { createTrackCall } from "./createTrackCall";
import { endCall } from "./endCall";
import { getCall } from "./getCall";
import { listCalls } from "./listCalls";

const logger = getLogger({ service: "apiserver", filePath: __filename });

/** An answer slower than this admits the call (add-billing-service D7). */
const ADMISSION_TIMEOUT_MS = 500;

/** Outbound admission from the authorization service, when it is enabled. */
function authzAdmission(): AdmitCall | undefined {
  if (!AUTHZ_SERVICE_ENABLED) return undefined;
  const client = new AuthzClient(`${AUTHZ_SERVICE_HOST}:${AUTHZ_SERVICE_PORT}`);
  return (request) =>
    client
      .checkSession(
        {
          accessKeyId: request.accessKeyId,
          appRef: request.appRef,
          callRef: request.callRef,
          callerNumber: request.from,
          ingressNumber: request.to,
          callDirection: "TO_PSTN"
        },
        ADMISSION_TIMEOUT_MS
      )
      .catch((e: Error) => {
        logger.warn("call admitted without an answer from authorization", {
          callRef: request.callRef,
          error: e.message
        });
        return { authorized: true };
      });
}

/**
 * A call's `calls.<ref>` entry in the session registry. The bucket opens on first use; a registry
 * that can't be read counts as no entry.
 */
function createRegistryCalls(nc: NatsConnection) {
  let kv: Promise<KV> | undefined;
  return async (ref: string) => {
    kv ??= Sessions.openSessions(nc);
    try {
      return await Sessions.getSession(await kv, "calls", ref);
    } catch (e) {
      kv = undefined;
      logger.warn("session registry unavailable", {
        error: (e as Error).message
      });
      return undefined;
    }
  };
}

async function buildService() {
  const callPublisher = await createCallPublisher(NATS_CONNECTION);
  const nc = await connect({ ...NATS, maxReconnectAttempts: -1 });
  const liveCalls = createLiveCalls(nc);
  const fetchSingleCall = createFetchSingleCallFromIndex(
    prisma as unknown as RecordsDb
  );

  return {
    definition: {
      serviceName: "Calls",
      pckg: "calls",
      version: "v1beta2",
      proto: "calls.proto"
    },
    handlers: {
      createCall: createCall(
        prisma,
        callPublisher,
        createIsWorkspaceNumber(routrNumbers()),
        authzAdmission()
      ),
      // Call history from the call-record index (add-call-record 7.1).
      listCalls: listCalls(
        createFetchCallsFromIndex(prisma as unknown as RecordsDb)
      ),
      getCall: getCall(fetchSingleCall),
      trackCall: createTrackCall(nc),
      endCall: endCall({
        registryCall: createRegistryCalls(nc),
        nodeCall: liveCalls.nodeCall,
        isWorkspaceApp: async (accessKeyId, appRef) =>
          !!(await prisma.application.findUnique({
            where: { ref: appRef, accessKeyId },
            select: { ref: true }
          })),
        addressOf: liveCalls.addressOf,
        roomr: Roomr.createRoomrPool(),
        fetchSingleCall
      })
    }
  };
}

export { buildService };
