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
import type { CreateCallRequest } from "@fonoster/types";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useSdk } from "~/lib/auth";
import { grpcCode, GrpcCode } from "~/lib/errors";
import { fromStreamStatus, LIVE, type TestCallStatus } from "./test-call";

type View = {
  status: TestCallStatus;
  /** When ANSWER came; the timer counts from here. */
  answeredAt?: number;
  /** When the answered call ended. */
  endedAt?: number;
};

type State = View & {
  /** The call's ref, once CreateCall answered: Hang up needs it. */
  ref?: string;
  /** EndCall is in flight. */
  hangingUp?: boolean;
  /** The last EndCall failed: the call goes on. */
  hangUpFailed?: boolean;
};

/** One placed call, outside React state so closing the drawer can read it. */
type Placed = {
  ref?: string;
  /** EndCall was sent (or the call is over): nothing more to send. */
  done: boolean;
  /** Closed before CreateCall answered: send EndCall as soon as the ref arrives. */
  endOnRef: boolean;
  /** Hang up was pressed: stream statuses are held back until EndCall answers. */
  hangingUp: boolean;
  /** The view the stream gave while Hang up was in flight. */
  held?: View;
};

/**
 * Places a test call and follows its TrackCall stream. hangUp() ends the call with EndCall and
 * shows it ended. Unmounting (closing the drawer) stops reading the stream and, while the call is
 * live, sends EndCall once without waiting for the answer.
 */
export function useTestCall() {
  const sdk = useSdk();
  const create = useMutation({
    mutationFn: (request: CreateCallRequest) => sdk.calls.createCall(request)
  });
  const [state, setState] = useState<State>({ status: "idle" });
  // Each start() is a run; a later run or stop() makes the earlier one stop updating state.
  const run = useRef(0);
  const stream = useRef<AsyncGenerator<unknown> | undefined>(undefined);
  const placed = useRef<Placed | undefined>(undefined);

  const stop = () => {
    run.current += 1;
    void stream.current?.return(undefined);
    stream.current = undefined;
  };

  const endCall = (call: Placed, ref: string) => {
    call.done = true;
    return sdk.calls.endCall(ref);
  };

  // Closing the drawer: a live call is ended, without waiting for the answer.
  const close = () => {
    const call = placed.current;
    placed.current = undefined;
    stop();
    if (!call || call.done) return;
    if (call.ref) void endCall(call, call.ref).catch(() => undefined);
    else call.endOnRef = true;
  };

  useEffect(() => close, []);

  const start = async (request: CreateCallRequest) => {
    stop();
    const mine = run.current;
    const current = () => run.current === mine;
    const call: Placed = { done: false, endOnRef: false, hangingUp: false };
    placed.current = call;
    setState({ status: "calling" });

    let created;
    try {
      created = await create.mutateAsync(request);
    } catch {
      call.done = true;
      if (current()) setState({ status: "idle" });
      return;
    }
    call.ref = created.ref;
    if (call.endOnRef) void endCall(call, created.ref).catch(() => undefined);
    if (!current()) {
      void created.statusStream.return(undefined);
      return;
    }
    stream.current = created.statusStream;
    setState((s) => ({ ...s, ref: created.ref }));

    const show = (view: View) => {
      if (!LIVE.includes(view.status)) call.done = true;
      if (call.hangingUp) call.held = view;
      else setState((s) => ({ ...view, ref: s.ref }));
    };

    let answeredAt: number | undefined;
    try {
      for await (const update of created.statusStream) {
        if (!current()) return;
        const status = fromStreamStatus(update.status);
        if (!status) continue;
        if (status === "answered") answeredAt = Date.now();
        show({ status, answeredAt });
      }
      if (!current()) return;
      // An answered call ends by closing the stream, with no final status.
      if (answeredAt)
        show({ status: "ended", answeredAt, endedAt: Date.now() });
    } catch {
      if (!current()) return;
      call.done = true;
      show({ status: "lost" });
    }
  };

  const hangUp = async () => {
    const call = placed.current;
    if (!call?.ref || call.done || call.hangingUp) return;
    const mine = run.current;
    call.hangingUp = true;
    setState((s) => ({ ...s, hangingUp: true, hangUpFailed: false }));
    try {
      await endCall(call, call.ref);
    } catch (e) {
      // NOT_FOUND: the call was already over.
      if (grpcCode(e) !== GrpcCode.NOT_FOUND) {
        const held = call.held;
        call.held = undefined;
        call.hangingUp = false;
        call.done = held ? !LIVE.includes(held.status) : false;
        if (run.current !== mine) return;
        setState((s) => ({
          ...s,
          ...(held ?? {}),
          hangingUp: false,
          hangUpFailed: true
        }));
        return;
      }
    }
    if (run.current !== mine) return;
    stop();
    setState((s) => {
      const answeredAt = s.answeredAt ?? call.held?.answeredAt;
      return {
        status: "ended",
        answeredAt,
        endedAt: answeredAt ? Date.now() : undefined
      };
    });
  };

  return {
    ...state,
    live: LIVE.includes(state.status),
    error: create.error,
    start,
    hangUp
  };
}
