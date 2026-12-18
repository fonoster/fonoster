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
import {
  getAccessKeyIdFromCall,
  GrpcErrorMessage,
  Roomr,
  Validators as V,
  withErrorHandlingAndValidation
} from "@fonoster/common";
import { getLogger } from "@fonoster/logger";
import { CallDetailRecord } from "@fonoster/types";
import { ServerInterceptingCall, status } from "@grpc/grpc-js";
import { notFoundError } from "../core/notFoundError";
import { EndCallRequest } from "./types";

const logger = getLogger({ service: "apiserver", filePath: __filename });

/** What EndCall reads to find a live call and its node, and how it ends it. */
type EndCallDeps = {
  /** The session registry's `calls.<ref>` entry; undefined when absent or unreadable. */
  registryCall: (ref: string) => Promise<Record<string, unknown> | undefined>;
  /** A call the nodes' events show live: its node and the app its metadata names. */
  nodeCall: (ref: string) => { appRef?: string; nodeRef: string } | undefined;
  /** Whether the app belongs to the workspace. */
  isWorkspaceApp: (accessKeyId: string, appRef: string) => Promise<boolean>;
  /** A node's Roomr address, from its heartbeats. */
  addressOf: (nodeRef: string) => string | undefined;
  roomr: Pick<Roomr.RoomrCalls, "endCall">;
  /** The call's record in the call-record index (createFetchSingleCallFromIndex). */
  fetchSingleCall: (
    accessKeyId: string,
    ref: string
  ) => Promise<CallDetailRecord | null | undefined>;
};

/**
 * The node holding a live call of the workspace, or undefined. A call is the workspace's when
 * its registry entry names the workspace (an app answered it), or when a node event of the
 * call names an app of the workspace (a call placed with CreateCall, ringing or answered).
 */
async function liveNodeOf(
  deps: EndCallDeps,
  accessKeyId: string,
  ref: string
): Promise<string | undefined> {
  const entry = await deps.registryCall(ref).catch(() => undefined);
  if (
    entry?.workspaceRef === accessKeyId &&
    typeof entry.nodeId === "string" &&
    entry.nodeId
  )
    return entry.nodeId;
  const seen = deps.nodeCall(ref);
  if (seen?.appRef && (await deps.isWorkspaceApp(accessKeyId, seen.appRef)))
    return seen.nodeRef;
  return undefined;
}

/**
 * EndCall: ends a live call of the workspace with Roomr's EndCall on the call's node (CANCEL
 * while it rings, BYE once answered; cause `removed`). A call that already has a record is over
 * and answers OK; anything else, including another workspace's call, answers NOT_FOUND.
 */
function endCall(deps: EndCallDeps) {
  const fn = async (
    call: { request: EndCallRequest },
    callback: (error?: GrpcErrorMessage, response?: unknown) => void
  ) => {
    const { ref } = call.request;
    const accessKeyId = getAccessKeyIdFromCall(
      call as unknown as ServerInterceptingCall
    );

    logger.verbose("call to endCall", { accessKeyId, ref });

    const nodeRef = await liveNodeOf(deps, accessKeyId, ref);

    if (!nodeRef) {
      if (await deps.fetchSingleCall(accessKeyId, ref)) {
        callback(null, {});
        return;
      }
      throw notFoundError(`Call not found: ${ref}`, { public: true });
    }

    const addr = deps.addressOf(nodeRef);
    if (!addr) {
      callback({
        code: status.UNAVAILABLE,
        message: `The call could not be ended: no address for node ${nodeRef}`
      });
      return;
    }

    try {
      await deps.roomr.endCall(addr, { callRef: ref });
    } catch (e) {
      // The node no longer has the call: it just ended.
      if (!(e instanceof Roomr.RoomrError && e.code === status.NOT_FOUND)) {
        logger.warn("call not ended", {
          ref,
          nodeRef,
          error: (e as Error).message
        });
        callback({
          code: status.UNAVAILABLE,
          message: `The call could not be ended: ${(e as Error).message}`
        });
        return;
      }
    }

    callback(null, {});
  };

  return withErrorHandlingAndValidation(fn, V.endCallRequestSchema);
}

export { endCall, EndCallDeps };
