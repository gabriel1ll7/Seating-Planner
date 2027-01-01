import React, {
  useMemo,
  useCallback,
  useEffect,
  useState,
  useRef,
} from "react";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  hoveredGuestIdAtom,
  isDraggingAtom,
  hoveredTableIdAtom,
  guestsAtom,
  editModeAtom,
  addGuestAtom,
  moveGuestAtom,
  guestSearchAtom,
  guestSearchMatchesAtom,
  importGuestsAtom,
  newGuestId,
  venueDataAtom,
} from "@/lib/atoms";
import { Guest, Table } from "../types/seatingChart";
import {
  MAX_REQUEST_BYTES,
  TOO_LARGE_ERROR,
  planGuestImport,
} from "../utils/guestImport";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  UserCircle,
  Users,
  Coffee,
  User2,
  Info,
  Table2 as TableIcon,
  ListPlus,
  Search,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useToast } from "@/components/ui/use-toast";
import {
  DndContext,
  DragOverlay,
  closestCenter,
  type DragStartEvent,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { DroppableTableSection } from "./DroppableTableSection";
import { ScrollIndicator } from "./ScrollIndicator";

interface SidebarProps {
  guests: Guest[];
  tables: Table[];
  isInSheet?: boolean;
}

const guestCount = (count: number) => `${count} guest${count === 1 ? "" : "s"}`;

// Mounted only while the dialog is open, so every opening starts empty
const BulkImportForm = ({ onDone }: { onDone: () => void }) => {
  const venueData = useAtomValue(venueDataAtom);
  const importGuests = useSetAtom(importGuestsAtom);
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const pendingFile = useRef<File | null>(null);

  const plan = useMemo(
    () => planGuestImport(text, venueData, newGuestId),
    [text, venueData],
  );
  const error = actionError ?? plan.error;

  const changeText = (value: string) => {
    pendingFile.current = null;
    setText(value);
    setActionError(null);
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    // Names from before must not stay importable while this file loads or if it fails
    changeText("");
    if (file.size > MAX_REQUEST_BYTES) {
      setActionError(TOO_LARGE_ERROR);
      return;
    }
    // Typing or choosing another file replaces the pending one, so a late result is ignored
    pendingFile.current = file;
    try {
      const contents = await file.text();
      if (pendingFile.current === file) changeText(contents);
    } catch {
      if (pendingFile.current === file) {
        setActionError("This file could not be read. Paste the names instead.");
      }
    }
  };

  const handleImport = () => {
    const result = importGuests(text);
    if (result.error) {
      setActionError(result.error);
      return;
    }
    toast({
      title: "Guests Imported",
      description: `Added ${guestCount(result.added)} to Unassigned Guests.`,
    });
    onDone();
  };

  return (
    <>
      <div className="grid gap-4">
        <div className="grid gap-2">
          <Label htmlFor="bulk-import-names">Guest names</Label>
          <textarea
            id="bulk-import-names"
            rows={8}
            value={text}
            onChange={(e) => changeText(e.target.value)}
            placeholder={'Ann Lee\nBob Stone\n"Smith, John"'}
            aria-invalid={error !== null}
            aria-describedby={
              error ? "bulk-import-hint bulk-import-error" : "bulk-import-hint"
            }
            className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:text-sm"
          />
          <p id="bulk-import-hint" className="text-sm text-muted-foreground">
            Put names that contain a comma in double quotes. A first line that
            says only Name or Guest is skipped.
          </p>
        </div>
        <div className="grid gap-2">
          <Label htmlFor="bulk-import-file">Or load a .txt or .csv file</Label>
          <Input
            id="bulk-import-file"
            type="file"
            accept=".txt,.csv"
            // Lets the same file be chosen again after it was fixed
            onClick={(e) => {
              e.currentTarget.value = "";
            }}
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </div>
        {error && (
          <p
            id="bulk-import-error"
            role="alert"
            className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
          >
            {error}
          </p>
        )}
        <p role="status" className="text-sm font-medium">
          {guestCount(plan.guests.length)} found
        </p>
      </div>
      <DialogFooter className="gap-2 sm:gap-0">
        <DialogClose asChild>
          <Button type="button" variant="outline">
            Cancel
          </Button>
        </DialogClose>
        <Button
          type="button"
          onClick={handleImport}
          disabled={error !== null || plan.guests.length === 0}
        >
          Import Guests
        </Button>
      </DialogFooter>
    </>
  );
};

export const Sidebar: React.FC<SidebarProps> = ({
  guests,
  tables,
  isInSheet,
}) => {
  const hoveredGuestId = useAtomValue(hoveredGuestIdAtom);
  const setHoveredGuestId = useSetAtom(hoveredGuestIdAtom);
  const setHoveredTableId = useSetAtom(hoveredTableIdAtom);
  const isDragging = useAtomValue(isDraggingAtom);
  const setGlobalGuests = useSetAtom(guestsAtom);
  const addGuest = useSetAtom(addGuestAtom);
  const moveGuest = useSetAtom(moveGuestAtom);
  const editMode = useAtomValue(editModeAtom);
  const [search, setSearch] = useAtom(guestSearchAtom);
  const searchMatches = useAtomValue(guestSearchMatchesAtom);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [newGuestNames, setNewGuestNames] = useState<Record<string, string>>(
    {},
  );
  const [activeDragData, setActiveDragData] = useState<Guest | null>(null);
  const [flashErrorTableId, setFlashErrorTableId] = useState<string | null>(
    null,
  );
  const { toast } = useToast();
  const [showUnassignedInput, setShowUnassignedInput] = useState(false);

  const scrollAreaContainerRef = useRef<HTMLDivElement>(null);
  const scrollContentWrapperRef = useRef<HTMLDivElement>(null);
  const [showScrollIndicator, setShowScrollIndicator] = useState(false);
  const [isScrolling, setIsScrolling] = useState(false);
  const scrollTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const pointerSensor = useSensor(PointerSensor, {
    activationConstraint: {
      delay: 150,
      tolerance: 5,
    },
  });

  const sensors = useSensors(pointerSensor);

  const handleGuestMouseEnter = (guestId: string) => {
    if (isDragging) return;
    setHoveredGuestId(guestId);
  };

  const handleGuestMouseLeave = () => {
    setHoveredGuestId(null);
  };

  const handleTableMouseEnter = (tableId: string) => {
    if (isDragging || tableId === "unassigned") return;
    setHoveredTableId(tableId);
  };

  const handleTableMouseLeave = () => {
    setHoveredTableId(null);
  };

  const tableMap = useMemo(() => {
    const map = new Map<string, Table>();
    tables.forEach((table) => map.set(table.id, table));
    return map;
  }, [tables]);

  const groupedGuests = useMemo(() => {
    const groups: Record<
      string,
      { tableNumber: number | null; tableCapacity?: number; guests: Guest[] }
    > = {
      unassigned: { tableNumber: null, guests: [] },
    };
    const unassignedGuestsFromLoop: Guest[] = [];

    tables.forEach((table) => {
      groups[table.id] = {
        tableNumber: table.number,
        tableCapacity: table.capacity,
        guests: [],
      };
    });

    guests.forEach((guest) => {
      const guestTableId = guest.tableId || "unassigned";

      if (guestTableId !== "unassigned" && tableMap.has(guestTableId)) {
        if (!groups[guestTableId]) {
          groups[guestTableId] = {
            tableNumber: tableMap.get(guestTableId)?.number ?? null,
            tableCapacity: tableMap.get(guestTableId)?.capacity,
            guests: [],
          };
        }
        groups[guestTableId].guests.push(guest);
      } else {
        groups["unassigned"].guests.push(guest);
      }
    });

    Object.values(groups).forEach((group) => {
      if (group.tableNumber !== null) {
        group.guests.sort((a, b) => (a.chairIndex ?? 0) - (b.chairIndex ?? 0));
      } else {
        group.guests.sort((a, b) => {
          const nameA = `${a.lastName}, ${a.firstName}`.toLowerCase();
          const nameB = `${b.lastName}, ${b.firstName}`.toLowerCase();
          return nameA.localeCompare(nameB);
        });
      }
    });

    const sortedGroupKeys = Object.keys(groups).sort((a, b) => {
      if (a === "unassigned") return -1;
      if (b === "unassigned") return 1;
      const numA = groups[a].tableNumber ?? Infinity;
      const numB = groups[b].tableNumber ?? Infinity;
      return numA - numB;
    });

    const sortedGroups: Record<
      string,
      { tableNumber: number | null; tableCapacity?: number; guests: Guest[] }
    > = {};
    sortedGroupKeys.forEach((key) => {
      sortedGroups[key] = groups[key];
    });
    return sortedGroups;
  }, [guests, tables, tableMap]);

  const totalGuestCount = guests.length;
  const assignedGuestCount = guests.filter((g) => g.tableId).length;

  const showTableFull = (tableId: string) => {
    toast({
      title: "Table Full",
      description: `Table ${tableMap.get(tableId)?.number} has no available seats.`,
      variant: "destructive",
      duration: 2000,
    });
    setFlashErrorTableId(tableId);
    setTimeout(() => {
      setFlashErrorTableId(null);
    }, 1000);
  };

  const handleAddGuestKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement>,
    tableId: string,
  ) => {
    if (!editMode) {
        toast({ title: "View-Only Mode", description: "Cannot add guests while in view-only mode.", variant: "destructive" });
        return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const name = (newGuestNames[tableId] || "").trim();
      if (!name) return;

      const result = addGuest(name, tableId === "unassigned" ? null : tableId);
      if (result === "full") showTableFull(tableId);
      if (result !== "ok") return;
      setNewGuestNames((prev) => ({ ...prev, [tableId]: "" }));
    }
  };

  const handleDragStart = (event: DragStartEvent) => {
    const { active } = event;
    const draggedGuest = guests.find((g) => g.id === active.id);
    setActiveDragData(draggedGuest || null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveDragData(null);
    if (!over) return;
    const targetTableId = over.id as string;
    const result = moveGuest(
      active.id as string,
      targetTableId === "unassigned" ? null : targetTableId,
    );
    if (result === "full") showTableFull(targetTableId);
  };

  const handleRemoveGuest = (guestIdToRemove: string) => {
    if (!editMode) {
        toast({ title: "View-Only Mode", description: "Cannot remove guests while in view-only mode.", variant: "destructive" });
        return;
    }
    setGlobalGuests((prevGuests) =>
      prevGuests.filter((guest) => guest.id !== guestIdToRemove),
    );
  };

  useEffect(() => {
    const container = scrollAreaContainerRef.current;
    const content = scrollContentWrapperRef.current;

    if (!container || !content) {
      return;
    }

    const handleScrollOrResize = () => {
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
      setIsScrolling(true);

      const isScrollable = content.scrollHeight > container.clientHeight;
      if (isScrollable) {
        const isAtBottom =
          container.scrollTop + container.clientHeight >=
          content.scrollHeight - 5;
        setShowScrollIndicator(!isAtBottom);
      } else {
        setShowScrollIndicator(false);
      }

      scrollTimeoutRef.current = setTimeout(() => {
        setIsScrolling(false);
      }, 150);
    };

    handleScrollOrResize();

    container.addEventListener("scroll", handleScrollOrResize);

    const resizeObserver = new ResizeObserver(handleScrollOrResize);
    resizeObserver.observe(container);
    resizeObserver.observe(content);

    return () => {
      container.removeEventListener("scroll", handleScrollOrResize);
      resizeObserver.disconnect();
      if (scrollTimeoutRef.current) {
        clearTimeout(scrollTimeoutRef.current);
      }
    };
  }, [groupedGuests]);

  const sidebarRootClasses = isInSheet
    ? "bg-sidebar flex flex-col h-full overflow-hidden"
    : "relative bg-sidebar flex flex-col h-full border-r border-sidebar-border/70 overflow-hidden lg:w-80";

  return (
    <div className={sidebarRootClasses}>
      <div className="absolute inset-0 texture-elegant opacity-90 pointer-events-none"></div>
      <div className="relative z-10 p-5 border-b border-sidebar-border/50 bg-sidebar-accent/5 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-medium text-sidebar-foreground">
            Guest List
          </h2>
          <Badge
            variant="outline"
            className="bg-sidebar-accent/10 text-sidebar-foreground shadow-sm border-sidebar-border/40 px-2.5 py-1"
          >
            <TableIcon size={14} className="mr-1.5" strokeWidth={1.5} />
            {tables.length} Table{tables.length === 1 ? "" : "s"}
          </Badge>
        </div>
        <div className="mt-4 space-y-3">
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-sidebar-foreground/70 pointer-events-none"
              aria-hidden="true"
            />
            <Input
              ref={searchInputRef}
              type="text"
              aria-label="Search guests by name or table"
              placeholder="Search name or Table 1"
              className="h-9 pl-9 pr-10 bg-sidebar-accent/20 border-sidebar-border/30 text-sidebar-foreground placeholder:text-sidebar-foreground/70"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Clear search"
                className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 text-sidebar-foreground/80"
                onClick={() => {
                  setSearch("");
                  // Keeps Delete and Ctrl+Z in the input instead of on the canvas
                  searchInputRef.current?.focus();
                }}
              >
                <X size={16} />
              </Button>
            )}
          </div>
          <p
            role="status"
            className={
              searchMatches ? "text-xs text-sidebar-foreground/80" : "sr-only"
            }
          >
            {searchMatches &&
              `Showing ${searchMatches.size} of ${guestCount(totalGuestCount)}`}
          </p>
          {editMode && (
            <Dialog open={isImportOpen} onOpenChange={setIsImportOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full text-sidebar-foreground/80 border-sidebar-border/50 hover:bg-sidebar-accent/30 hover:text-sidebar-foreground"
                >
                  <ListPlus size={16} className="mr-2" />
                  Bulk Import
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[425px]">
                <DialogHeader>
                  <DialogTitle>Bulk Import Guests</DialogTitle>
                  <DialogDescription>
                    Paste one name per line, or separate names with commas.
                  </DialogDescription>
                </DialogHeader>
                <BulkImportForm onDone={() => setIsImportOpen(false)} />
              </DialogContent>
            </Dialog>
          )}
        </div>
      </div>

      {Object.keys(groupedGuests).length === 0 ? (
        <div className="relative z-10 flex-1 flex items-center justify-center text-sidebar-foreground/70 text-center px-4">
          <div className="bg-sidebar-accent/5 rounded-lg p-7 border border-sidebar-border/30 max-w-60 shadow-sm">
            <User2
              size={36}
              className="mx-auto mb-4 text-sidebar-primary/60"
              strokeWidth={1.5}
            />
            <p className="font-medium text-sidebar-foreground mb-2">
              No guests assigned yet
            </p>
            <p className="text-sm leading-relaxed">
              Click chairs on tables to assign guests to your seating chart
            </p>
          </div>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          collisionDetection={closestCenter}
        >
          <ScrollArea
            ref={scrollAreaContainerRef}
            className="relative flex-1 p-5 z-10"
          >
            <div ref={scrollContentWrapperRef} className="space-y-4">
              {Object.entries(groupedGuests).map(([tableId, groupData]) => {
                const isUnassigned = groupData.tableNumber === null;
                return (
                  <DroppableTableSection
                    key={tableId}
                    tableId={tableId}
                    groupData={groupData}
                    visibleGuestIds={searchMatches}
                    isUnassigned={isUnassigned}
                    hoveredGuestId={hoveredGuestId}
                    newGuestName={newGuestNames[tableId] || ""}
                    onNewGuestNameChange={(id, value) =>
                      setNewGuestNames((prev) => ({ ...prev, [id]: value }))
                    }
                    onNewGuestSubmit={(e, id) => handleAddGuestKeyDown(e, id)}
                    onTableMouseEnter={handleTableMouseEnter}
                    onTableMouseLeave={handleTableMouseLeave}
                    onGuestMouseEnter={handleGuestMouseEnter}
                    onGuestMouseLeave={handleGuestMouseLeave}
                    onGuestRemove={handleRemoveGuest}
                    isFlashingError={tableId === flashErrorTableId}
                    isInputVisible={
                      isUnassigned ? showUnassignedInput : undefined
                    }
                    onToggleInput={
                      isUnassigned
                        ? () => setShowUnassignedInput((prev) => !prev)
                        : undefined
                    }
                  />
                );
              })}
            </div>
          </ScrollArea>

          <DragOverlay>
            {activeDragData ? (
              <div className="bg-sidebar p-3 rounded-md shadow-xl border border-primary/50 flex items-center opacity-90 cursor-grabbing">
                <UserCircle size={18} className="mr-2 text-primary shrink-0" />
                <span className="font-medium text-sidebar-primary truncate">
                  {activeDragData.firstName} {activeDragData.lastName}
                </span>
              </div>
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
      <ScrollIndicator isVisible={showScrollIndicator && !isScrolling} />
    </div>
  );
};
