import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AvailabilityBadge, StatusBadge } from "./common/Badge";
import { Button } from "./common/Button";
import { StatCard } from "./common/Card";
import { Tabs } from "./common/Tabs";
import { MetricBar } from "./charts/MetricBar";
import { DataTable } from "./data-display/DataTable";
import { Pagination } from "./data-display/Pagination";
import { ConfirmDialog } from "./feedback/ConfirmDialog";
import { SearchBar } from "./forms/SearchBar";

describe("Reusable component primitives", () => {
  it("renders status and availability badges cleanly", () => {
    render(
      <>
        <StatusBadge status="operator_confirmed" />
        <AvailabilityBadge availability="hardware_pending" />
      </>,
    );
    expect(screen.getByText("operator confirmed")).toBeInTheDocument();
    expect(screen.getByText("HARDWARE INTEGRATION PENDING")).toBeInTheDocument();
  });

  it("supports button loading state and disables interaction", () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" loading onClick={onClick}>
        Dispatch
      </Button>,
    );
    const btn = screen.getByRole("button", { name: /dispatch/i });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("renders StatCard, MetricBar, and Tabs interactions", () => {
    const onTab = vi.fn();
    render(
      <>
        <StatCard label="Active incidents" value={4} meta="Live API" />
        <MetricBar label="Capacity" value={30} max={60} display="30 / 60" />
        <Tabs
          tabs={[
            { id: "a", label: "Overview", badge: 2 },
            { id: "b", label: "Timeline" },
          ]}
          active="a"
          onChange={onTab}
        />
      </>,
    );
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "30");
    fireEvent.click(screen.getByRole("tab", { name: /timeline/i }));
    expect(onTab).toHaveBeenCalledWith("b");
  });

  it("handles DataTable sorting, empty states, and Pagination", () => {
    const onSort = vi.fn();
    const onOffset = vi.fn();
    render(
      <>
        <DataTable
          columns={[
            { key: "id", header: "ID", sortable: true, render: (r: { id: string; name: string }) => r.id },
            { key: "name", header: "Name", render: (r) => r.name },
          ]}
          rows={[{ id: "1", name: "Central Bus Stand" }]}
          rowKey={(r) => r.id}
          sort={{ key: "id", direction: "asc" }}
          onSort={onSort}
        />
        <Pagination total={45} limit={20} offset={0} onOffsetChange={onOffset} />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "ID" }));
    expect(onSort).toHaveBeenCalledWith({ key: "id", direction: "desc" });
    fireEvent.click(screen.getByRole("button", { name: /next page/i }));
    expect(onOffset).toHaveBeenCalledWith(20);
  });

  it("supports SearchBar clear button and ConfirmDialog Escape/confirm handlers", () => {
    const onSearch = vi.fn();
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <>
        <SearchBar value="bus" onChange={onSearch} placeholder="Find incident" />
        <ConfirmDialog open title="Confirm abort" message="Abort simulated flight?" onConfirm={onConfirm} onCancel={onCancel} danger />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: /clear search/i }));
    expect(onSearch).toHaveBeenCalledWith("");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
