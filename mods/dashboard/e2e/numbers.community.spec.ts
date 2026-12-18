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
import type { Page } from "@playwright/test";
import { ada, expect, test, tokens } from "./fixtures";
import {
  applications,
  calls,
  emptyReply,
  gate,
  grpcError,
  type GrpcWebMock,
  type StreamStep
} from "./grpc-web";
import { lastRequest, SipNetwork } from "./sipnet";

test.use({ variant: "community" });

const ROUTED = "+1 809 555 0177";
const NOT_ROUTED = "+1 809 555 0188";
const SIP_ROUTED = "+1 809 555 0100";

const FAILED_PRECONDITION = 9;
const RESOURCE_EXHAUSTED = 8;
const NOT_FOUND = 5;
const UNAVAILABLE = 14;

const Status = calls.TrackCallResponse.Status;
const update = (status: keyof typeof Status, after?: Promise<unknown>) => {
  const message = new calls.TrackCallResponse();
  message.setStatus(Status[status]);
  return { message, after } as StreamStep;
};

async function signIn(page: Page, api: GrpcWebMock) {
  const net = new SipNetwork();
  const trunkRef = net.addTrunk({
    name: "Altice",
    inboundUri: "altice.pstn.fonoster.local"
  });
  net.addNumber({
    name: "Billing inbound",
    telUrl: "tel:+18095550177",
    trunkRef,
    appRef: "app-receptionist"
  });
  net.addNumber({ name: "Spare", telUrl: "tel:+18095550188", trunkRef });
  net.addNumber({
    name: "Support desk",
    telUrl: "tel:+18095550100",
    trunkRef,
    agentAor: "sip:maria@acme.sip.fonoster.local"
  });
  net.install(api);
  api
    .on("Identity/ExchangeCredentials", () => tokens(ada))
    .on("Applications/ListApplications", () => {
      const app = new applications.Application();
      app.setRef("app-receptionist");
      app.setName("Receptionist");
      app.setType(applications.ApplicationType.AUTOPILOT);
      const list = new applications.ListApplicationsResponse();
      list.setItemsList([app]);
      return list;
    });
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(ada.email);
  await page.getByLabel("Password", { exact: true }).fill("pw");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: /Acme Support/ }).click();
  await expect(page).toHaveURL(/\/w\/ws-1$/);
  await page.getByRole("link", { name: "Numbers", exact: true }).click();
  await expect(
    page.getByRole("row", { name: /Billing inbound/ })
  ).toContainText("Receptionist");
}

/**
 * CreateCall answers each call with the next reply (refs call-1, call-2…); TrackCall streams the
 * next steps; EndCall answers OK.
 */
function placeCalls(
  api: GrpcWebMock,
  calls_: ({ error: { code: number; message: string } } | StreamStep[])[]
) {
  let n = 0;
  let current: StreamStep[] = [];
  api
    .on("Calls/CreateCall", () => {
      const next = calls_[n++];
      if (!next) throw new Error("no more calls planned");
      if (!Array.isArray(next)) return next;
      current = next;
      const response = new calls.CreateCallResponse();
      response.setRef(`call-${n}`);
      return response;
    })
    .on("Calls/TrackCall", () => ({ stream: current }))
    .on("Calls/EndCall", () => emptyReply());
}

/** A stream step that never comes: the call's stream stays open, as TrackCall's does. */
const open = () => ({ end: true, after: gate().promise }) as StreamStep;

/** The refs EndCall was sent, in order. */
const endCallRefs = (api: GrpcWebMock) =>
  api
    .callsTo("Calls/EndCall")
    .map((c) => calls.EndCallRequest.deserializeBinary(c.request).getRef());

async function openTestCall(page: Page, number: string) {
  await page.getByRole("button", { name: `Actions for ${number}` }).click();
  await page.getByRole("menuitem", { name: /Test call/ }).click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();
  return drawer;
}

test("[DSH-068] a test call from a routed number sends its E.164 and follows the status to the end", async ({
  page,
  api
}) => {
  const ring = gate();
  const answer = gate();
  const hangUp = gate();
  // The answered call ends by closing the stream, with no final status.
  placeCalls(api, [
    [
      update("TRYING"),
      update("PROGRESS", ring.promise),
      update("ANSWER", answer.promise),
      { end: true, after: hangUp.promise }
    ]
  ]);
  await signIn(page, api);

  const drawer = await openTestCall(page, ROUTED);
  await expect(drawer.getByRole("heading", { name: ROUTED })).toBeVisible();
  await expect(
    drawer.getByText("Test call. Receptionist answers the call.")
  ).toBeVisible();
  const field = drawer.getByLabel("Number to call");
  await expect(field).toBeFocused();

  // Not E.164: refused in the drawer, nothing sent.
  await field.fill("555-0100");
  await drawer.getByRole("button", { name: "Call" }).click();
  await expect(
    drawer.getByText("Enter a number to call, e.g. +18095550100")
  ).toBeVisible();
  expect(api.callsTo("Calls/CreateCall")).toHaveLength(0);

  await field.fill("+15551234567");
  await field.press("Enter");
  await expect(drawer.getByText("Calling…", { exact: true })).toBeVisible();
  expect(api.callsTo("Calls/CreateCall")).toHaveLength(1);
  expect(
    lastRequest(api, "Calls/CreateCall", calls, "CreateCallRequest")
  ).toMatchObject({
    from: "+18095550177",
    to: "+15551234567",
    appRef: "app-receptionist"
  });

  // While the call is live: read-only, Hang up instead of Call, and the note.
  await expect(field).toHaveAttribute("readonly", "");
  await expect(drawer.getByRole("button", { name: /Call/ })).toHaveCount(0);
  await expect(drawer.getByRole("button", { name: "Hang up" })).toBeVisible();
  await expect(
    drawer.getByText("Closing this panel ends the call.")
  ).toBeVisible();

  ring.open();
  await expect(drawer.getByText("Ringing…", { exact: true })).toBeVisible();
  answer.open();
  await expect(drawer.getByText("Answered", { exact: true })).toBeVisible();
  await expect(drawer.getByLabel("Call time")).toHaveText(/^0:0\d$/);
  hangUp.open();
  await expect(drawer.getByText("Call ended", { exact: true })).toBeVisible();
  await expect(drawer.getByLabel("Call time")).toHaveText(/^0:0\d$/);
  await expect(
    drawer.getByRole("button", { name: "Call again" })
  ).toBeVisible();
  await expect(field).not.toHaveAttribute("readonly", "");
  await expect(field).toHaveValue("+15551234567");
  expect(api.callsTo("Calls/CreateCall")).toHaveLength(1);
});

test("[DSH-068] a refused test call says why, and an unanswered one says how it ended", async ({
  page,
  api
}) => {
  placeCalls(api, [
    grpcError(
      FAILED_PRECONDITION,
      "The call was refused: insufficient_balance"
    ),
    grpcError(RESOURCE_EXHAUSTED, "no_capacity"),
    [update("TRYING"), update("BUSY")],
    [update("TRYING"), update("NOANSWER")],
    [update("TRYING"), update("PROGRESS"), update("FAILED")]
  ]);
  await signIn(page, api);
  const drawer = await openTestCall(page, ROUTED);
  const field = drawer.getByLabel("Number to call");
  await field.fill("+15551234567");

  await drawer.getByRole("button", { name: "Call" }).click();
  const alert = drawer.getByRole("alert");
  await expect(alert).toHaveText(
    "Credits have run out. Calls are paused in this workspace."
  );
  await expect(alert).toBeFocused();
  expect(api.callsTo("Calls/TrackCall")).toHaveLength(0);
  await expect(field).toHaveValue("+15551234567");

  await drawer.getByRole("button", { name: "Call" }).click();
  await expect(alert).toHaveText(
    "No line is free to place the call. Try again in a minute."
  );
  expect(api.callsTo("Calls/TrackCall")).toHaveLength(0);

  await drawer.getByRole("button", { name: "Call" }).click();
  await expect(drawer.getByText("Busy", { exact: true })).toBeVisible();
  await expect(
    drawer.getByText("The line was busy. Try again later.")
  ).toBeVisible();
  await expect(drawer.getByText("Answered", { exact: true })).toHaveCount(0);

  await drawer.getByRole("button", { name: "Call again" }).click();
  await expect(drawer.getByText("No answer", { exact: true })).toBeVisible();
  await expect(
    drawer.getByText("Nobody answered. Try again, or check the number.")
  ).toBeVisible();

  await drawer.getByRole("button", { name: "Call again" }).click();
  await expect(drawer.getByText("Call failed", { exact: true })).toBeVisible();
  await expect(
    drawer.getByText("The call couldn't be completed. Try again.")
  ).toBeVisible();
  expect(api.callsTo("Calls/CreateCall")).toHaveLength(5);
});

/** Signs in, opens the Test call drawer on the routed number and places a call. */
async function placeTestCall(page: Page, api: GrpcWebMock) {
  await signIn(page, api);
  const drawer = await openTestCall(page, ROUTED);
  await drawer.getByLabel("Number to call").fill("+15551234567");
  await drawer.getByRole("button", { name: "Call" }).click();
  return drawer;
}

test("[DSH-071] Hang up on a ringing call sends EndCall with its ref and shows Call ended", async ({
  page,
  api
}) => {
  const fail = gate();
  // A ringing call ended this way streams FAILED: the drawer still says Call ended.
  placeCalls(api, [
    [update("TRYING"), update("PROGRESS"), update("FAILED", fail.promise)]
  ]);
  const drawer = await placeTestCall(page, api);
  await expect(drawer.getByText("Ringing…", { exact: true })).toBeVisible();
  await expect(drawer.getByRole("status")).toHaveText(
    "Closing this panel ends the call."
  );

  await drawer.getByRole("button", { name: "Hang up" }).click();
  await expect(drawer.getByText("Call ended", { exact: true })).toBeVisible();
  expect(endCallRefs(api)).toEqual(["call-1"]);
  await expect(drawer.getByLabel("Call time")).toHaveCount(0);
  await expect(
    drawer.getByRole("button", { name: "Call again" })
  ).toBeVisible();
  await expect(drawer.getByLabel("Number to call")).not.toHaveAttribute(
    "readonly",
    ""
  );

  fail.open();
  await page.waitForTimeout(300);
  await expect(drawer.getByText("Call ended", { exact: true })).toBeVisible();
  await expect(drawer.getByText("Call failed")).toHaveCount(0);
  expect(endCallRefs(api)).toEqual(["call-1"]);
});

test("[DSH-071] Hang up on an answered call shows Call ended with the call time", async ({
  page,
  api
}) => {
  placeCalls(api, [
    [update("TRYING"), update("PROGRESS"), update("ANSWER"), open()]
  ]);
  const drawer = await placeTestCall(page, api);
  await expect(drawer.getByText("Answered", { exact: true })).toBeVisible();

  await drawer.getByRole("button", { name: "Hang up" }).click();
  await expect(drawer.getByText("Call ended", { exact: true })).toBeVisible();
  await expect(drawer.getByLabel("Call time")).toHaveText(/^0:0\d$/);
  expect(endCallRefs(api)).toEqual(["call-1"]);
});

test("[DSH-071] Hang up on a call already over shows Call ended; a failed one says so and can be retried", async ({
  page,
  api
}) => {
  placeCalls(api, [
    [update("TRYING"), update("PROGRESS"), open()],
    [update("TRYING"), update("PROGRESS"), update("ANSWER"), open()]
  ]);
  api.on("Calls/EndCall", () => grpcError(NOT_FOUND, "Call not found: call-1"));
  const drawer = await placeTestCall(page, api);
  await expect(drawer.getByText("Ringing…", { exact: true })).toBeVisible();
  await drawer.getByRole("button", { name: "Hang up" }).click();
  await expect(drawer.getByText("Call ended", { exact: true })).toBeVisible();

  // The second call: the node can't be reached, so the call goes on.
  api.on("Calls/EndCall", () =>
    grpcError(UNAVAILABLE, "The call could not be ended: timed out")
  );
  await drawer.getByRole("button", { name: "Call again" }).click();
  await expect(drawer.getByText("Answered", { exact: true })).toBeVisible();
  await drawer.getByRole("button", { name: "Hang up" }).click();
  await expect(
    drawer.getByText("Couldn't end the call. Try again, or hang up the phone.")
  ).toBeVisible();
  await expect(drawer.getByText("Answered", { exact: true })).toBeVisible();
  const hangUp = drawer.getByRole("button", { name: "Hang up" });
  await expect(hangUp).toBeEnabled();

  api.on("Calls/EndCall", () => emptyReply());
  await hangUp.click();
  await expect(drawer.getByText("Call ended", { exact: true })).toBeVisible();
  expect(endCallRefs(api)).toEqual(["call-1", "call-2", "call-2"]);
});

test("[DSH-071] closing the drawer mid-call sends EndCall once and returns focus to the row", async ({
  page,
  api
}) => {
  const ring = gate();
  placeCalls(api, [[update("TRYING"), update("PROGRESS", ring.promise)]]);
  const drawer = await placeTestCall(page, api);
  await expect(drawer.getByText("Calling…", { exact: true })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Hang up" })).toBeEnabled();

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  await expect(
    page.getByRole("button", { name: `Actions for ${ROUTED}` })
  ).toBeFocused();
  ring.open();
  await page.waitForTimeout(300);
  expect(endCallRefs(api)).toEqual(["call-1"]);
});

test("[DSH-071] closing the drawer before CreateCall answers sends EndCall once the ref arrives", async ({
  page,
  api
}) => {
  const created = gate();
  placeCalls(api, [[update("TRYING"), update("PROGRESS"), open()]]);
  api.on("Calls/CreateCall", async () => {
    await created.promise;
    const response = new calls.CreateCallResponse();
    response.setRef("call-1");
    return response;
  });
  const drawer = await placeTestCall(page, api);
  await expect(drawer.getByText("Calling…", { exact: true })).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Hang up" })).toBeDisabled();

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
  expect(endCallRefs(api)).toEqual([]);
  created.open();
  await expect.poll(() => endCallRefs(api)).toEqual(["call-1"]);
  await page.waitForTimeout(300);
  expect(endCallRefs(api)).toEqual(["call-1"]);
});

test("[DSH-068] a number not routed to an Agent or app can't be tested", async ({
  page,
  api
}) => {
  placeCalls(api, []);
  await signIn(page, api);
  for (const number of [SIP_ROUTED, NOT_ROUTED]) {
    await page.getByRole("button", { name: `Actions for ${number}` }).click();
    const item = page.getByRole("menuitem", { name: /Test call/ });
    await expect(item).toHaveAttribute("aria-disabled", "true");
    await expect(item).toContainText(
      "Route this number to an Agent or app to test it"
    );
    await item.click({ force: true });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
  expect(api.callsTo("Calls/CreateCall")).toHaveLength(0);
});

test("[DSH-070] call parameters reach the app as the CreateCall request's metadata", async ({
  page,
  api
}) => {
  placeCalls(api, [[update("BUSY")]]);
  await signIn(page, api);

  const drawer = await openTestCall(page, ROUTED);
  await drawer.getByLabel("Number to call").fill("+15551234567");
  await drawer.getByRole("button", { name: "Parameters" }).click();
  const add = drawer.getByRole("button", { name: "+ Add parameter" });
  await add.click();
  await add.click();
  await drawer.getByLabel("Parameter 1 name").fill("name");
  await drawer.getByLabel("Parameter 1 value").fill("Juan Pérez");
  await drawer.getByLabel("Parameter 2 value").fill("15000");

  // A value with no name: no call, and the message.
  await drawer.getByRole("button", { name: "Call" }).click();
  await expect(drawer.getByText("Give this parameter a name.")).toBeVisible();
  expect(api.callsTo("Calls/CreateCall")).toHaveLength(0);

  await drawer.getByLabel("Parameter 2 name").fill("amount");
  await drawer.getByRole("button", { name: "Call" }).click();
  await expect(drawer.getByText("Busy", { exact: true })).toBeVisible();
  const sent = api.callsTo("Calls/CreateCall");
  expect(sent).toHaveLength(1);
  expect(
    calls.CreateCallRequest.deserializeBinary(sent[0].request)
      .getMetadata()
      ?.toJavaScript()
  ).toEqual({ name: "Juan Pérez", amount: "15000" });
  await expect(drawer.getByText("Give this parameter a name.")).toHaveCount(0);
});
