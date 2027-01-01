import React, { useEffect, useMemo, useState, useCallback } from "react";
import { Sidebar } from "./Sidebar";
import { Header, type SaveStatus } from "./Header";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import { CanvasStage } from "./CanvasStage";
import { useAtom, useSetAtom, useAtomValue } from "jotai";
import {
  baseShapesAtom,
  guestsAtom,
  addTableAtom,
  totalGuestsAtom,
  shapeAtomsAtom,
  venueSpaceLockedAtom,
  selectedShapeIdAtom,
  isPanningAtom,
  eventTitleAtom,
  editModeAtom,
} from "@/lib/atoms";
import { Shape } from "@/lib/atoms";
import { Table, VenueElement } from "../types/seatingChart";
import { GuestAssignmentModal } from "./GuestAssignmentModal";
import { RenameElementModal } from "./RenameElementModal";
import { SortedCanvasStageAdapter } from "./SortedCanvasStageAdapter";
import { useVenuePersistence } from "@/hooks/useVenuePersistence";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";

// Placeholder for useMediaQuery hook
const useMediaQuery = (query: string) => {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const media = window.matchMedia(query);
    if (media.matches !== matches) {
      setMatches(media.matches);
    }
    const listener = () => setMatches(media.matches);
    window.addEventListener("resize", listener);
    return () => window.removeEventListener("resize", listener);
  }, [matches, query]);
  return matches;
};

export const SeatingChartApp = () => {
  const { toast } = useToast();
  const {
    session,
    isLoading,
    isMissing,
    loadError,
    retryLoad,
    handleResetVenue,
    attemptUnlock,
    forgetKey,
    retrySave,
    keepDraft,
    loadServerVersion,
  } = useVenuePersistence();
  const { saveError, announcePin, pin, keyStored } = session;
  const editMode = pin !== null;

  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const isDesktop = useMediaQuery("(min-width: 1024px)");

  useEffect(() => {
    if (isDesktop && isSheetOpen) {
      setIsSheetOpen(false);
    }
  }, [isDesktop, isSheetOpen]);

  const saveStatus: SaveStatus = useMemo(() => {
    if (session.saving) return "saving";
    if (session.dirty) return "unsaved";
    return "saved";
  }, [session.saving, session.dirty]);

  const setBaseShapes = useSetAtom(baseShapesAtom);
  const setGuests = useSetAtom(guestsAtom);
  const addTable = useSetAtom(addTableAtom);
  const [totalGuests] = useAtom(totalGuestsAtom);
  const [guestsValue] = useAtom(guestsAtom);
  const [shapeAtoms] = useAtom(shapeAtomsAtom);
  const [baseShapesValue] = useAtom(baseShapesAtom);
  const [isVenueLocked, setIsVenueLocked] = useAtom(venueSpaceLockedAtom);
  const [selectedShapeIdValue, setSelectedShapeId] =
    useAtom(selectedShapeIdAtom);
  const [eventTitle] = useAtom(eventTitleAtom);

  const venueSpaceExists = useMemo(
    () =>
      baseShapesValue.some(
        (shape) => shape.type === "venue" && shape.title === "Venue Space",
      ),
    [baseShapesValue],
  );

  useEffect(() => {
    if (loadError && !isMissing) {
      toast({
        title: "Error Loading Venue",
        description:
          loadError.message || "Could not load venue data from server.",
        variant: "destructive",
      });
    }
  }, [loadError, isMissing, toast]);

  useEffect(() => {
    if (saveError) {
      toast({
        title: "Error Saving Venue",
        description:
          saveError.message || "Could not save venue data to server.",
        variant: "destructive",
      });
    }
  }, [saveError, toast]);

  useEffect(() => {
    if (announcePin && pin) {
      toast({
        title: "Copy your edit key",
        description: `${
          keyStored
            ? "This browser saves it, but you need a copy to edit on other devices or after this browser's data is cleared."
            : "This browser has not saved it, so you need a copy to edit this venue after you reload the page."
        } Open Edit key in the header to copy it.`,
        duration: 15000,
      });
    }
  }, [announcePin, pin, keyStored, toast]);

  const handleReset = useCallback(() => {
    if (
      window.confirm(
        "Are you sure you want to clear the canvas and start a new venue?",
      )
    ) {
      void handleResetVenue();
    }
  }, [handleResetVenue]);

  const handleLoadServerVersion = () => {
    if (
      window.confirm(
        "Load the server version? This discards your unsaved changes.",
      )
    ) {
      loadServerVersion();
    }
  };

  const handleForgetKey = (): boolean => {
    const question = keyStored
      ? "Forget the edit key in this browser and lock editing?"
      : "Lock editing?";
    const draftWarning = session.dirty
      ? " You also need it to save your unsaved changes."
      : "";
    if (
      !window.confirm(
        `${question} You need the key to edit here again, and a lost key cannot be recovered.${draftWarning}`,
      )
    ) {
      return false;
    }
    const removed = forgetKey();
    toast(
      removed
        ? {
            title: "Editing Locked",
            description: keyStored
              ? "The edit key was removed from this browser. Enter it to edit again."
              : "Enter the edit key to edit again.",
          }
        : {
            title: "Edit Key Not Removed",
            description:
              "Editing is locked, but this browser may still have the key. Clear this site's data to remove it.",
            variant: "destructive",
          },
    );
    return true;
  };

  const handleAddTable = () => {
    const newTable = addTable();
    if (!newTable) {
      toast({
        title: "View-Only Mode",
        description: "Cannot add tables while in view-only mode.",
        variant: "destructive",
      });
      return;
    }

    toast({
      title: "Table Added",
      description: `Table ${newTable.number} added.`,
    });
  };

  const handleAddVenueElement = () => {
    if (editMode === false) {
      toast({
        title: "View-Only Mode",
        description: "Cannot add venue elements while in view-only mode.",
        variant: "destructive",
      });
      return;
    }
    const randomHue = Math.floor(Math.random() * 360);
    const randomSaturation = 30 + Math.floor(Math.random() * 30);
    const randomLightness = 75 + Math.floor(Math.random() * 15);
    const alpha = 0.3;
    const randomColor = `hsla(${randomHue}, ${randomSaturation}%, ${randomLightness}%, ${alpha})`;

    const newElement: VenueElement = {
      id: `venue-${Date.now()}`,
      type: "venue",
      title: "New Element",
      x: 100 + Math.random() * 100,
      y: 100 + Math.random() * 100,
      width: 200,
      height: 150,
      color: randomColor,
    };
    setBaseShapes((prevShapes) => [...prevShapes, newElement]);

    toast({
      title: "Venue Element Added",
      description: "A new venue element has been added.",
    });
  };

  const handleAddVenueSpace = () => {
    if (editMode === false) {
      toast({
        title: "View-Only Mode",
        description: "Cannot add venue space while in view-only mode.",
        variant: "destructive",
      });
      return;
    }
    if (venueSpaceExists) {
      toast({
        title: "Action Denied",
        description: "A Venue Space element already exists.",
        variant: "destructive",
      });
      return;
    }

    const newId = `venuespace-${Date.now()}`;
    const newVenueSpace: VenueElement = {
      id: newId,
      type: "venue",
      title: "Venue Space",
      x: 50,
      y: 50,
      width: 800,
      height: 600,
      color: "rgba(0, 0, 0, 0)",
      stroke: "#333333",
      strokeWidth: 2,
    };

    setBaseShapes((prevShapes) => [...prevShapes, newVenueSpace]);

    setIsVenueLocked(false);
    setSelectedShapeId(newId);

    toast({
      title: "Venue Space Added",
      description:
        "The main venue area has been defined and selected. It is currently unlocked.",
    });
  };

  const handleToggleVenueLock = () => {
    if (editMode === false) {
      toast({
        title: "View-Only Mode",
        description: "Cannot toggle venue lock while in view-only mode.",
        variant: "destructive",
      });
      return;
    }
    const nextLockedState = !isVenueLocked;
    setIsVenueLocked(nextLockedState);

    const venueSpaceElement = baseShapesValue.find(
      (shape) => shape.type === "venue" && shape.title === "Venue Space",
    );
    const venueSpaceId = venueSpaceElement?.id;

    if (!nextLockedState && venueSpaceId) {
      setSelectedShapeId(venueSpaceId);
    } else if (
      nextLockedState &&
      venueSpaceId &&
      selectedShapeIdValue === venueSpaceId
    ) {
      setSelectedShapeId(null);
    }

    toast({
      title: `Venue Space ${nextLockedState ? "Locked" : "Unlocked"}`,
      description: `The Venue Space element is now ${nextLockedState ? "locked and cannot be moved/resized" : "unlocked for editing"}.`,
    });
  };

  const showAddVenueSpaceRequiredToast = () => {
    toast({
      title: "Action Unavailable",
      description:
        "Please add and define the Venue Space first before adding tables or other elements.",
      variant: "destructive",
      duration: 3000,
    });
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <p>Loading Venue...</p>
      </div>
    );
  }

  if (!session.data) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 h-screen p-8 text-center">
        <p role="alert">
          {isMissing
            ? "This venue does not exist."
            : "This venue could not be loaded. Check your connection and try again."}
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => void retryLoad()}>
            Try again
          </Button>
          <Button onClick={() => void handleResetVenue()}>
            Create a new venue
          </Button>
        </div>
      </div>
    );
  }

  const draftLocation = session.stored
    ? "They are kept on this device."
    : "This browser cannot store them, so keep this page open.";
  const draftReason = session.localOnly
    ? "This venue is not on the server yet. "
    : session.conflict
      ? "This venue was changed somewhere else. "
      : "";
  // Edits that are about to be saved automatically need no action
  const needsAction = session.dirty && !session.saving && !session.scheduled;

  return (
    <div className="flex flex-col h-screen overflow-hidden">
      <Header
        totalGuests={totalGuests}
        onReset={handleReset}
        onAddTable={handleAddTable}
        onAddVenueElement={handleAddVenueElement}
        onAddVenueSpace={handleAddVenueSpace}
        isVenueSpacePresent={venueSpaceExists}
        isVenueSpaceLocked={isVenueLocked}
        onToggleVenueLock={handleToggleVenueLock}
        onShowDisabledInfo={showAddVenueSpaceRequiredToast}
        saveStatus={saveStatus}
        onToggleMobileSidebar={() => setIsSheetOpen((prev) => !prev)}
        isMobileSidebarOpen={isSheetOpen}
        attemptUnlock={attemptUnlock}
        slug={session.slug}
        isLocalOnly={session.localOnly}
        isKeyStored={keyStored}
        onForgetKey={handleForgetKey}
      />
      {needsAction && (
        <div
          role={session.conflict ? "alert" : "status"}
          className="flex flex-wrap items-center justify-center gap-3 border-b border-border/40 bg-secondary/20 px-4 py-2 text-sm text-foreground"
        >
          <p>
            {draftReason}You have unsaved changes. {draftLocation}
            {!editMode &&
              (session.localOnly
                ? " Reload the page to save them as a new venue."
                : " Enter the edit key to save them.")}
          </p>
          {session.server && (
            <Button
              size="sm"
              variant="outline"
              onClick={handleLoadServerVersion}
            >
              Load server version
            </Button>
          )}
          {editMode && (
            <Button
              size="sm"
              onClick={session.conflict ? keepDraft : retrySave}
            >
              {session.conflict ? "Keep my version" : "Save now"}
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-1 overflow-hidden">
        {isDesktop ? (
          <Sidebar
            guests={guestsValue}
            tables={baseShapesValue.filter(
              (s): s is Table => s.type === "table",
            )}
          />
        ) : (
          <Sheet open={isSheetOpen} onOpenChange={setIsSheetOpen}>
            <SheetContent
              side="left"
              className="w-72 sm:w-80 p-0 overflow-y-auto"
            >
              <SheetHeader className="p-5 pb-2 sr-only">
                <SheetTitle>Guest List and Tables</SheetTitle>
                <SheetDescription>
                  Add guests and assign them to tables.
                </SheetDescription>
              </SheetHeader>
              <Sidebar
                guests={guestsValue}
                tables={baseShapesValue.filter(
                  (s): s is Table => s.type === "table",
                )}
                isInSheet={true}
              />
            </SheetContent>
          </Sheet>
        )}
        <div className="flex-1 min-w-0 flex flex-col p-4 md:p-5 border-l border-border/40 bg-background/50">
          <div
            className="flex-1 relative rounded-lg border border-border/40 shadow-md overflow-hidden"
            tabIndex={1}
          >
            <SortedCanvasStageAdapter shapeAtoms={shapeAtoms} />
          </div>
        </div>
      </div>
      <GuestAssignmentModal />
      <RenameElementModal />
    </div>
  );
};
