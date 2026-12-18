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
import { NatsConnection, StringCodec } from "nats";
import { MEDIA_CALL_EVENTS_WILDCARD, NODE_HEARTBEAT_WILDCARD } from "../envs";
import { createNodeDirectory } from "../outbound/createNodeDirectory";
import { TRACK_CALL_DEFAULTS } from "./createTrackCall";

const sc = StringCodec();

type LiveCall = { nodeRef: string; appRef?: string; at: number };

/**
 * The calls this replica has seen live in the Roomr nodes' events (`roomr.events.<call_ref>`),
 * with their node and the app their metadata names, and the nodes' addresses from their
 * heartbeats. A call is forgotten on its `call.ended`, or after the longest a call can last.
 */
function createLiveCalls(
  nc: NatsConnection,
  options: { now?: () => number; maxMs?: number } = {}
) {
  const now = options.now ?? Date.now;
  const maxMs = options.maxMs ?? TRACK_CALL_DEFAULTS.maxMs;
  const nodes = createNodeDirectory();
  const calls = new Map<string, LiveCall>();

  const parse = (data: Uint8Array) => {
    try {
      const v = JSON.parse(sc.decode(data));
      return v && typeof v === "object"
        ? (v as Record<string, unknown>)
        : undefined;
    } catch {
      return undefined;
    }
  };

  const onEvent = (event: Record<string, unknown>) => {
    const ref = typeof event.call_ref === "string" ? event.call_ref : "";
    const nodeRef = typeof event.node_ref === "string" ? event.node_ref : "";
    if (!ref || !nodeRef) return;
    if (event.type === "call.ended") {
      calls.delete(ref);
      return;
    }
    const metadata = (
      event.metadata && typeof event.metadata === "object" ? event.metadata : {}
    ) as Record<string, unknown>;
    const known = calls.get(ref);
    const appRef =
      typeof metadata.app_ref === "string" && metadata.app_ref
        ? metadata.app_ref
        : known?.appRef;
    // Map.set on a known key keeps its place, so the order stays first-seen order.
    calls.set(ref, { nodeRef, appRef, at: known?.at ?? now() });
    // Insertion order is first-seen order: drop the calls older than any call can be.
    for (const [r, c] of calls) {
      if (now() - c.at <= maxMs) break;
      calls.delete(r);
    }
  };

  const events = nc.subscribe(MEDIA_CALL_EVENTS_WILDCARD, {
    callback: (err, msg) => {
      if (err) return;
      const event = parse(msg.data);
      if (event) onEvent(event);
    }
  });
  const heartbeats = nc.subscribe(NODE_HEARTBEAT_WILDCARD, {
    callback: (err, msg) => {
      if (err) return;
      const beat = parse(msg.data);
      if (beat) nodes.note(beat);
    }
  });

  return {
    nodeCall(ref: string) {
      const c = calls.get(ref);
      return c ? { nodeRef: c.nodeRef, appRef: c.appRef } : undefined;
    },
    addressOf: (nodeRef: string) => nodes.addressOf(nodeRef),
    stop() {
      events.unsubscribe();
      heartbeats.unsubscribe();
    }
  };
}

export { createLiveCalls };
