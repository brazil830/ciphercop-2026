import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Dispatch, Incident, IncidentDetail } from "../../types";
import { DispatchPanel } from "../drone/DispatchPanel";
import { IncidentQueue } from "./IncidentQueue";
import { NewInput } from "./NewInput";
import { ReviewPanel } from "./ReviewPanel";

function makeIncident(id: string, overrides: Partial<Incident> = {}): Incident {
  return {
    id,
    status: "awaiting_review",
    scenario: "crowd",
    reported_location: "Central Square",
    location: {
      latitude: 13.0827,
      longitude: 80.2707,
      resolution_status: "resolved",
      source: "walkie_talkie",
    },
    geometry: { type: "Point", coordinates: [80.2707, 13.0827] },
    h3_cell: null,
    created_at: "2026-11-20T10:00:00Z",
    updated_at: "2026-11-20T10:00:00Z",
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("IncidentQueue filters, search, sorting and pagination", () => {
  it("filters by search query, status and paginates beyond 8 records", () => {
    const items = Array.from({ length: 10 }, (_, idx) =>
      makeIncident(`0000000${idx}-0000-0000-0000-000000000000`, {
        reported_location: idx === 9 ? "Special Harbor Sector" : `Zone ${idx}`,
        status: idx === 9 ? "dispatched" : "awaiting_review",
        created_at: `2026-11-20T0${idx}:00:00Z`,
      }),
    );

    render(<IncidentQueue incidents={items} selectedId={null} onSelect={vi.fn()} />);

    expect(screen.getByText(/Showing 1–8 of 10/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /next page/i }));
    expect(screen.getByText(/Showing 9–10 of 10/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filter status"), { target: { value: "dispatched" } });
    expect(screen.getByText("Special Harbor Sector")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search incidents"), { target: { value: "nonexistent-loc" } });
    expect(screen.getByText(/No matching incidents/i)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Reset filters/i })[0]);
    expect(screen.getByText(/Showing 1–8 of 10/i)).toBeInTheDocument();
  });
});

describe("NewInput intake modes (Public Tip & Direct Incident)", () => {
  it("validates coordinate pairs and submits Direct Incident and Public Tip endpoints cleanly", async () => {
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) => {
      if (url.endsWith("/incidents")) {
        return new Response(JSON.stringify(makeIncident("new-inc-1")), {
          status: 201,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.endsWith("/inputs/public-tips")) {
        return new Response(
          JSON.stringify({ input_id: "tip-11112222", incident_id: "new-inc-1", verification_status: "unverified" }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const onCreated = vi.fn();
    render(
      <NewInput
        canSubmitMedia
        canCreateIncident
        selectedIncidentId="11111111-1111-1111-1111-111111111111"
        onCreated={onCreated}
        onCamera={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Direct Incident/i }));
    fireEvent.click(screen.getByLabelText(/Specify resolved coordinates/i));
    fireEvent.change(screen.getByLabelText(/Direct latitude/i), { target: { value: "999" } });
    fireEvent.change(screen.getByLabelText(/Direct longitude/i), { target: { value: "80.2" } });
    fireEvent.click(screen.getByRole("button", { name: /Create incident/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/latitude \[-90, 90\]/i);

    fireEvent.change(screen.getByLabelText(/Direct latitude/i), { target: { value: "13.0827" } });
    fireEvent.click(screen.getByRole("button", { name: /Create incident/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("new-inc-1"));
    const postIncCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/incidents"));
    expect(postIncCall?.[1]).toMatchObject({ method: "POST" });

    fireEvent.click(screen.getByRole("tab", { name: /Public Tip/i }));
    fireEvent.change(screen.getByLabelText(/Public tip observation/i), { target: { value: "Smoke near south gate" } });
    fireEvent.click(screen.getByRole("button", { name: /Submit public tip/i }));

    expect(await screen.findByText(/Public tip tip-1111 logged \(unverified\)/i)).toBeInTheDocument();
  });
});

describe("ReviewPanel reset (FE-09) & PATCH /incidents/{id}", () => {
  it("resets stale draft inputs when incident changes and submits PATCH status update", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/metrics")) {
        return new Response(JSON.stringify({ incident_id: "i", failed_stages: [], total_input_to_dispatch_s: null, inputs: [] }), { status: 200 });
      }
      if (url.includes("/incidents/inc-2") && init?.method === "PATCH") {
        return new Response(JSON.stringify(makeIncident("inc-2", { status: "ready_for_dispatch" })), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const inc1: IncidentDetail = {
      ...makeIncident("inc-1", { reported_location: "Old Location", location: { latitude: null, longitude: null, resolution_status: "unresolved", source: null } }),
      observations: [],
    };
    const inc2: IncidentDetail = {
      ...makeIncident("inc-2", { reported_location: "New Plaza" }),
      observations: [],
    };

    const onChanged = vi.fn();
    const { rerender } = render(<ReviewPanel incident={inc1} canReview canUpdate onChanged={onChanged} refreshKey={0} />);
    const latInput = screen.getByLabelText("Latitude") as HTMLInputElement;
    fireEvent.change(latInput, { target: { value: "13.01" } });
    expect(latInput.value).toBe("13.01");

    rerender(<ReviewPanel incident={inc2} canReview canUpdate onChanged={onChanged} refreshKey={0} />);
    const updatedLocInput = screen.getByLabelText("Reported location description") as HTMLInputElement;
    expect(updatedLocInput.value).toBe("New Plaza");

    fireEvent.change(screen.getByLabelText("Workflow status"), { target: { value: "ready_for_dispatch" } });
    fireEvent.click(screen.getByRole("button", { name: /Save incident update/i }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});

describe("DispatchPanel sticky Idempotency-Key & custom coordinates (FE-08)", () => {
  it("reuses the exact Idempotency-Key on retry and supports custom target coordinates", async () => {
    const capturedKeys: string[] = [];
    let attempt = 0;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      attempt += 1;
      const headers = new Headers(init?.headers);
      capturedKeys.push(headers.get("Idempotency-Key") ?? "");
      if (attempt === 1) {
        return new Response(JSON.stringify({ error: { code: "GATEWAY_TIMEOUT", message: "Transient timeout" } }), { status: 504 });
      }
      return new Response(JSON.stringify({ dispatch_id: "disp-new", status: "queued" }), { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const inc = makeIncident("inc-1");
    const dispatches: Dispatch[] = [];
    const onChanged = vi.fn();
    render(<DispatchPanel incident={inc} dispatches={dispatches} telemetry={[]} canDispatch onChanged={onChanged} />);

    fireEvent.click(screen.getByRole("button", { name: /Dispatch simulated drone/i }));
    fireEvent.click(screen.getByLabelText(/Override target coordinates/i));
    fireEvent.change(screen.getByLabelText(/Target latitude/i), { target: { value: "13.091" } });
    fireEvent.click(screen.getByRole("button", { name: /Confirm dispatch/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Transient timeout/i);
    fireEvent.click(screen.getByRole("button", { name: /Confirm dispatch/i }));

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(capturedKeys).toHaveLength(2);
    expect(capturedKeys[0]).not.toBe("");
    expect(capturedKeys[0]).toBe(capturedKeys[1]);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      mode: "simulation",
      operator_confirmed: true,
      target: { latitude: 13.091, longitude: 80.2707 },
    });
  });
});
