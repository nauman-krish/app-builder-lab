import { useRef, useState, type FormEvent } from "react";
import { useHostConnection, useIms } from "@adobe/aio-commerce-lib-admin-ui/web";
import actionUrls from "../config.json";

type Status = "received" | "delivered" | "failed";
type Attempt = {
  attempt_id: string;
  status: Status;
  event_at: string;
  completed_at: string | null;
  capture_id: string | null;
  error_category: string | null;
};
type HistoryPage = {
  current: { status: Status } | null;
  attempts: Attempt[];
  nextCursor: string | null;
};
type View =
  | { state: "idle" | "loading" | "failed" }
  | { state: "loaded"; customerId: string; page: HistoryPage };

const HISTORY_ACTION = "welcome-history/delivery-history";
const formatTime = (value: string | null) => (value ? new Date(value).toLocaleString() : "-");

/** Read-only welcome delivery history for one customer. */
export function MainPage() {
  const { data: ims, error: imsError } = useIms();
  const { actions, error: hostError } = useHostConnection();
  if (imsError) throw imsError;
  if (hostError) throw hostError;
  const { imsToken, imsOrgId } = ims;

  const [customerId, setCustomerId] = useState("");
  const [view, setView] = useState<View>({ state: "idle" });
  const latestRequest = useRef(0);

  async function load(id: string, previous?: HistoryPage) {
    const request = ++latestRequest.current;
    if (!previous) setView({ state: "loading" });
    try {
      const url = new URL(actionUrls[HISTORY_ACTION]);
      url.searchParams.set("customerId", id);
      if (previous?.nextCursor) url.searchParams.set("cursor", previous.nextCursor);
      const response = await fetch(url, {
        headers: { authorization: `Bearer ${imsToken}`, "x-gw-ims-org-id": imsOrgId },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const page = (await response.json()) as HistoryPage;
      if (request !== latestRequest.current) return;
      const attempts = [...(previous?.attempts ?? []), ...page.attempts];
      setView({ state: "loaded", customerId: id, page: { ...page, attempts } });
    } catch {
      if (request === latestRequest.current) setView({ state: "failed" });
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void load(customerId);
  }

  return (
    <main>
      <h1>Nauman Welcome Delivery History</h1>
      <form onSubmit={submit}>
        <label htmlFor="customer-id">Customer ID</label>{" "}
        <input
          id="customer-id"
          inputMode="numeric"
          onChange={(event) => setCustomerId(event.target.value.trim())}
          pattern="[1-9][0-9]{0,9}"
          required
          title="The numeric ID from the Customers grid"
          value={customerId}
        />{" "}
        <button disabled={view.state === "loading"} type="submit">Show history</button>{" "}
        <button onClick={() => void actions.close()} type="button">Close</button>
      </form>
      {view.state === "loading" && <p role="status">Loading…</p>}
      {view.state === "failed" && (
        <p role="alert">Could not load the delivery history. This does not mean there were no attempts.</p>
      )}
      {view.state === "loaded" && (
        <Attempts onMore={() => void load(view.customerId, view.page)} page={view.page} />
      )}
    </main>
  );
}

function Attempts({ page, onMore }: { page: HistoryPage; onMore: () => void }) {
  if (page.attempts.length === 0) return <p>No delivery attempts yet for this customer.</p>;
  return (
    <>
      <p>Current status: {page.current?.status ?? "not available"}</p>
      <table>
        <thead>
          <tr>
            <th scope="col">Customer created</th>
            <th scope="col">Status</th>
            <th scope="col">Completed</th>
            <th scope="col">Capture ID</th>
            <th scope="col">Error</th>
          </tr>
        </thead>
        <tbody>
          {page.attempts.map((attempt) => (
            <tr key={attempt.attempt_id}>
              <td>{formatTime(attempt.event_at)}</td>
              <td>{attempt.status}</td>
              <td>{formatTime(attempt.completed_at)}</td>
              <td>{attempt.capture_id ?? "-"}</td>
              <td>{attempt.error_category ?? "-"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {page.nextCursor && <button onClick={onMore} type="button">Load older attempts</button>}
    </>
  );
}
