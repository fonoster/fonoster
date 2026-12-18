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
import type { INumber } from "@fonoster/types";
import {
  ChevronRight,
  Lock,
  Phone,
  PhoneMissed,
  PhoneOff,
  Trash2
} from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { PanelAction } from "~/agents/parts";
import { CALLS_PAUSED } from "~/billing/calls-paused";
import { useCallsPaused } from "~/billing/calls-paused.service";
import { Alert } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Field } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Sheet, SheetContent } from "~/components/ui/sheet";
import { cn } from "~/lib/utils";
import { formatNumber } from "./routing";
import {
  fromNumber,
  pausedByBilling,
  readParameters,
  testCallError,
  toE164,
  VIEWS,
  type ParameterRow,
  type TestCallStatus
} from "./test-call";
import { useTestCall } from "./use-test-call";

function elapsed(since: number | undefined, now: number) {
  if (!since) return "0:00";
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function TestCallDrawer({
  number,
  appName,
  onOpenChange,
  returnFocusTo
}: {
  /** The Number to call from; the drawer is open while it's set. */
  number?: INumber;
  /** The Agent or app the Number routes to. */
  appName: string;
  onOpenChange: (open: boolean) => void;
  /** The row's actions button: the menu item that opened this is gone by now. */
  returnFocusTo: (number: INumber) => HTMLElement | null;
}) {
  return (
    <Sheet open={Boolean(number)} onOpenChange={onOpenChange}>
      {number && (
        <TestCall
          number={number}
          appName={appName}
          returnFocusTo={returnFocusTo}
        />
      )}
    </Sheet>
  );
}

/** Mounted while the drawer is open: closing it ends a live call. */
function TestCall({
  number,
  appName,
  returnFocusTo
}: {
  number: INumber;
  appName: string;
  returnFocusTo: (number: INumber) => HTMLElement | null;
}) {
  const call = useTestCall();
  const { paused, refresh } = useCallsPaused();
  const [to, setTo] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [parametersOpen, setParametersOpen] = useState(false);
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const alertRef = useRef<HTMLDivElement>(null);
  const noteId = useId();
  const alertId = useId();
  const hangUpAlertId = useId();

  useEffect(() => {
    if (call.error) alertRef.current?.focus();
    // Refused because billing paused calls: the bar and the disabled button follow.
    if (pausedByBilling(call.error)) void refresh();
  }, [call.error, refresh]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (call.live || paused) return;
    const e164 = toE164(to);
    setInvalid(!e164);
    const read = readParameters(rows);
    const bad = "errors" in read;
    // Keyed by row, so a message stays on its row when another is removed.
    setRowErrors(
      bad
        ? Object.fromEntries(
            Object.entries(read.errors).map(([i, m]) => [rows[+i].key, m])
          )
        : {}
    );
    if (bad) setParametersOpen(true);
    if (!e164 || bad || !number.appRef) return;
    const metadata = Object.keys(read.parameters).length
      ? { metadata: read.parameters }
      : {};
    void call.start({
      from: fromNumber(number.telUrl),
      to: e164,
      appRef: number.appRef,
      ...metadata
    });
  };

  return (
    <SheetContent
      monoTitle
      title={formatNumber(number.telUrl)}
      description={`Test call. ${appName} answers the call.`}
      onCloseAutoFocus={(event) => {
        const target = returnFocusTo(number);
        if (!target) return;
        event.preventDefault();
        target.focus();
      }}
      footer={
        call.live ? (
          <>
            <span />
            <Button
              type="button"
              variant="destructive"
              disabled={!call.ref || call.hangingUp}
              onClick={() => void call.hangUp()}
              aria-describedby={call.hangUpFailed ? hangUpAlertId : undefined}
            >
              <PhoneOff aria-hidden /> Hang up
            </Button>
          </>
        ) : (
          <>
            {paused && !call.error ? (
              <span id={noteId} className="text-sm text-muted-foreground">
                {CALLS_PAUSED}
              </span>
            ) : (
              <span />
            )}
            <Button
              type="submit"
              form="test-call-form"
              disabled={paused}
              aria-describedby={
                paused ? (call.error ? alertId : noteId) : undefined
              }
            >
              <Phone aria-hidden />
              {call.status === "idle" ? "Call" : "Call again"}
            </Button>
          </>
        )
      }
    >
      <form
        id="test-call-form"
        onSubmit={onSubmit}
        className="flex flex-col gap-[22px]"
        noValidate
      >
        <Field
          label="Number to call"
          error={
            invalid ? "Enter a number to call, e.g. +18095550100" : undefined
          }
        >
          {(a11y) => (
            <div className="relative">
              <Input
                {...a11y}
                value={to}
                onChange={(event) => setTo(event.target.value)}
                readOnly={call.live}
                placeholder="+18095550100"
                inputMode="tel"
                autoComplete="off"
                className={cn(
                  "font-mono",
                  call.live && "bg-muted pr-9 text-muted-foreground"
                )}
              />
              {call.live && (
                <Lock
                  className="absolute top-1/2 right-3 size-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
              )}
            </div>
          )}
        </Field>
        <Parameters
          rows={rows}
          onRowsChange={setRows}
          open={parametersOpen}
          onOpenChange={setParametersOpen}
          errors={rowErrors}
          readOnly={call.live}
        />
        {call.status !== "idle" && <CallStatus {...call} />}
        {call.live && (
          <Alert variant="note">Closing this panel ends the call.</Alert>
        )}
        {call.live && call.hangUpFailed && (
          <Alert variant="error" id={hangUpAlertId}>
            Couldn't end the call. Try again, or hang up the phone.
          </Alert>
        )}
        {call.error && (
          <Alert variant="error" ref={alertRef} tabIndex={-1} id={alertId}>
            {testCallError(call.error)}
          </Alert>
        )}
      </form>
    </SheetContent>
  );
}

type Row = ParameterRow & { key: number };

/** Call parameters, sent as CreateCall's metadata. Closed and empty each time the drawer opens. */
function Parameters({
  rows,
  onRowsChange,
  open,
  onOpenChange,
  errors,
  readOnly
}: {
  rows: Row[];
  onRowsChange: (rows: Row[]) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Messages by row key. */
  errors: Record<number, string>;
  readOnly: boolean;
}) {
  const id = useId();
  const nextKey = useRef(0);
  // The row "+ Add parameter" just added: its Name takes focus once it renders.
  const focusKey = useRef<number | undefined>(undefined);
  const names = useRef(new Map<number, HTMLInputElement>());

  useEffect(() => {
    if (focusKey.current === undefined) return;
    names.current.get(focusKey.current)?.focus();
    focusKey.current = undefined;
  }, [rows]);

  const add = () => {
    const key = nextKey.current++;
    focusKey.current = key;
    onRowsChange([...rows, { key, name: "", value: "" }]);
  };
  const update = (key: number, change: Partial<ParameterRow>) =>
    onRowsChange(rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const remove = (key: number) =>
    onRowsChange(rows.filter((r) => r.key !== key));
  const field = cn(readOnly && "bg-muted text-muted-foreground");

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => onOpenChange(!open)}
          className="flex w-fit cursor-pointer items-center gap-1.5 rounded-control font-display text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight
            className={cn("size-3.5 transition-transform", open && "rotate-90")}
            aria-hidden
          />
          Parameters
        </button>
        {open && !readOnly && (
          <PanelAction className="text-xs" onClick={add}>
            + Add parameter
          </PanelAction>
        )}
      </div>
      {open && (
        <div id={id} className="flex flex-col gap-2">
          <p className="font-display text-[11px] text-text-secondary">
            Sent to the app when the call starts, as text.
          </p>
          {rows.length === 0 ? (
            <p className="font-display text-xs text-muted-foreground">
              No parameters.
            </p>
          ) : (
            <div className="rounded-control border border-border">
              <table
                className="w-full text-left font-mono text-xs"
                aria-label="Parameters"
              >
                <thead>
                  <tr className="h-8 font-display text-[11px] uppercase text-muted-foreground">
                    <th scope="col" className="w-36 px-3 font-normal">
                      Name
                    </th>
                    <th scope="col" className="px-3 font-normal">
                      Value
                    </th>
                    <th scope="col" className="w-10 px-3 font-normal">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => {
                    const error = errors[row.key];
                    const errorId = `${id}-${row.key}-error`;
                    return (
                      <tr
                        key={row.key}
                        className="group border-t border-border align-top"
                      >
                        <td className="px-1.5 py-1">
                          <Input
                            ref={(el) => {
                              if (el) names.current.set(row.key, el);
                              else names.current.delete(row.key);
                            }}
                            aria-label={`Parameter ${i + 1} name`}
                            aria-invalid={Boolean(error)}
                            aria-describedby={error ? errorId : undefined}
                            compact
                            spellCheck={false}
                            autoComplete="off"
                            value={row.name}
                            readOnly={readOnly}
                            onChange={(e) =>
                              update(row.key, { name: e.target.value })
                            }
                            className={field}
                          />
                          {error && (
                            <p
                              id={errorId}
                              role="alert"
                              className="pt-1 font-display text-[11px] text-destructive"
                            >
                              {error}
                            </p>
                          )}
                        </td>
                        <td className="px-1.5 py-1">
                          <Input
                            aria-label={`Parameter ${i + 1} value`}
                            compact
                            spellCheck={false}
                            autoComplete="off"
                            value={row.value}
                            readOnly={readOnly}
                            onChange={(e) =>
                              update(row.key, { value: e.target.value })
                            }
                            className={field}
                          />
                        </td>
                        <td className="px-1.5 py-1">
                          {!readOnly && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                              aria-label={`Remove parameter ${i + 1}`}
                              onClick={() => remove(row.key)}
                            >
                              <Trash2 className="size-3.5" aria-hidden />
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const ICONS: Partial<Record<TestCallStatus, typeof Phone>> = {
  ended: PhoneOff,
  busy: PhoneMissed,
  noAnswer: PhoneMissed,
  failed: PhoneMissed,
  lost: PhoneMissed
};

function CallStatus({
  status,
  answeredAt,
  endedAt
}: {
  status: TestCallStatus;
  answeredAt?: number;
  endedAt?: number;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (status !== "answered") return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  if (status === "idle") return null;
  const view = VIEWS[status];
  const Icon = ICONS[status] ?? Phone;
  // A call ended before the answer has no call time.
  const timed = status === "answered" || (status === "ended" && !!answeredAt);

  return (
    <section
      aria-label="Call status"
      className="flex flex-col items-center gap-3.5 rounded-xl border border-border bg-background px-6 py-7 text-center"
    >
      <span className="flex size-16 items-center justify-center rounded-full bg-muted">
        <span
          className={cn(
            "flex size-11 items-center justify-center rounded-full bg-card",
            status === "answered" ? "text-primary" : "text-muted-foreground",
            (status === "calling" || status === "ringing") && "animate-pulse"
          )}
        >
          <Icon className="size-5" aria-hidden />
        </span>
      </span>
      <div className="flex flex-col gap-1" aria-live="polite">
        <p className="font-display text-[15px] font-medium">{view.title}</p>
        {timed ? (
          <p
            className="font-mono text-sm text-muted-foreground"
            aria-label="Call time"
          >
            {elapsed(answeredAt, status === "ended" ? (endedAt ?? now) : now)}
          </p>
        ) : (
          view.line && (
            <p className="font-display text-[13px] text-muted-foreground">
              {view.line}
            </p>
          )
        )}
      </div>
    </section>
  );
}
