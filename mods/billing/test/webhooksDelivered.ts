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
import { StripeFakeServer } from "@fonoster/stripe-fake";

/**
 * Waits until the Stripe fake has attempted every webhook that is due. A fixed sleep here loses
 * webhooks on a slow runner: the test then reads the account before Stripe's news reached it.
 */
export async function webhooksDelivered({
  fake
}: StripeFakeServer): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (
    fake.deliveries.some(
      (d) => !d.done && d.nextAt !== undefined && d.nextAt <= fake.now()
    )
  ) {
    if (Date.now() > deadline)
      throw new Error("the Stripe fake still has webhooks to deliver");
    await new Promise((r) => setTimeout(r, 5));
  }
}
