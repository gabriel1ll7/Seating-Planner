import {
  Moon,
  Sun,
  RotateCcw,
  Users,
  Square,
  BookOpen,
  Lock,
  Unlock,
  Save,
  Check,
  Armchair,
  Utensils,
  Menu,
  X,
  KeyRound,
  Undo2,
  Redo2,
  Link2,
  Copy,
  Trash2,
  Download,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/components/ThemeProvider";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useAtom, useAtomValue, useSetAtom, useStore } from "jotai";
import {
  baseShapesAtom,
  guestsAtom,
  eventTitleAtom,
  editModeAtom,
  venuePinAtom,
  pinEntryAtom,
  canUndoAtom,
  canRedoAtom,
  undoAtom,
  redoAtom,
} from "@/lib/atoms";
import { stageAtom } from "@/lib/stageAtom";
import {
  ExportError,
  exportBaseName,
  exportGuestListToCsv,
  exportStageToPng,
} from "@/utils/exportUtils";
import { isEditCredential } from "@shared/types/venue";
import { useToast } from "@/components/ui/use-toast";

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  const toggleTheme = () => {
    setTheme(theme === "dark" ? "light" : "dark");
  };

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon"
            onClick={toggleTheme}
            className="border-accent/30 bg-accent/5 hover:bg-accent/15 hover:border-accent/50 relative h-10 w-10 shadow-sm transition-all duration-300"
          >
            <Sun className="h-[1.2rem] w-[1.2rem] rotate-0 scale-100 transition-all duration-300 dark:-rotate-90 dark:scale-0" />
            <Moon className="absolute h-[1.2rem] w-[1.2rem] rotate-90 scale-0 transition-all duration-300 dark:rotate-0 dark:scale-100" />
            <span className="sr-only">Toggle theme</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          <p>Switch to {theme === "dark" ? "light" : "dark"} mode</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

interface IconControlProps {
  label: string;
  hint: string;
  icon: LucideIcon;
  disabled: boolean;
  onClick: () => void;
}

const IconControl: React.FC<IconControlProps> = ({
  label,
  hint,
  icon: Icon,
  disabled,
  onClick,
}) => (
  <TooltipProvider delayDuration={300}>
    <Tooltip>
      <TooltipTrigger asChild>
        {/* A disabled button gets no events, so the wrapper opens the tooltip */}
        <span className="inline-flex" tabIndex={disabled ? 0 : undefined}>
          <Button
            variant="outline"
            size="icon"
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            className="h-9 w-9 border-accent/30 bg-accent/5 hover:bg-accent/15 shadow-sm"
          >
            <Icon size={16} strokeWidth={1.5} />
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent className="bg-card text-card-foreground border-border">
        <p>{hint}</p>
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>
);

interface EditKeyDialogProps {
  editKey: string;
  isLocalOnly: boolean;
  isKeyStored: boolean;
  onForgetKey: () => void;
}

const EditKeyDialog: React.FC<EditKeyDialogProps> = ({
  editKey,
  isLocalOnly,
  isKeyStored,
  onForgetKey,
}) => {
  const [copyStatus, setCopyStatus] = useState("");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(editKey);
      setCopyStatus("Edit key copied.");
    } catch {
      setCopyStatus("Could not copy. Select the key and copy it yourself.");
    }
  };

  return (
    <Dialog onOpenChange={() => setCopyStatus("")}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="h-10 border-accent/30 bg-accent/5 hover:bg-accent/15 shadow-sm"
        >
          <KeyRound size={16} className="mr-1.5 text-primary/80" />
          Edit key
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Your edit key</DialogTitle>
          <DialogDescription>
            {isLocalOnly
              ? "This venue is not on the server yet. The key works once the venue is saved there. "
              : "Anyone with this key can edit this venue. "}
            {isKeyStored
              ? "This browser saves it, so you can still edit after you reload the page. Keep a copy for other devices and in case this browser's data is cleared."
              : isLocalOnly
                ? "This browser could not save the key, and you lose it if you reload the page first."
                : "This browser has not saved it, so keep a copy to edit again after you reload the page."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="edit-key">Edit key</Label>
          <div className="flex gap-2">
            <Input
              id="edit-key"
              readOnly
              value={editKey}
              onFocus={(e) => e.target.select()}
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 font-mono"
            />
            <Button type="button" onClick={handleCopy}>
              <Copy size={16} className="mr-1.5" /> Copy
            </Button>
          </div>
          <p role="status" className="min-h-5 text-sm text-muted-foreground">
            {copyStatus}
          </p>
        </div>
        {/* An unsaved venue has no server key yet, so nothing could unlock it again */}
        {!isLocalOnly && (
          <div className="grid gap-2 border-t border-border/40 pt-4">
            <p className="text-sm text-muted-foreground">
              {isKeyStored
                ? "Finished on a shared device? Remove the key from this browser. You need your copy to edit here again."
                : "Finished editing? You need your copy of the key to edit here again."}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={onForgetKey}
              className="h-auto min-h-10 whitespace-normal"
            >
              <Lock size={16} className="mr-1.5 shrink-0" />
              {isKeyStored ? "Forget key and lock editing" : "Lock editing"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

const ExportDialog: React.FC<{ slug: string }> = ({ slug }) => {
  const store = useStore(); // Read on click, so edits do not re-render this
  const [isExporting, setIsExporting] = useState(false);
  const [status, setStatus] = useState({ message: "", isError: false });

  const handleExport = async (format: "PNG" | "CSV") => {
    if (isExporting) return;
    setIsExporting(true);
    setStatus({ message: `Preparing ${format}...`, isError: false });
    try {
      const baseName = exportBaseName(store.get(eventTitleAtom), slug);
      if (format === "PNG") {
        await exportStageToPng(store.get(stageAtom), { baseName });
      } else {
        exportGuestListToCsv(store.get(baseShapesAtom), store.get(guestsAtom), {
          baseName,
        });
      }
      setStatus({ message: `${format} download started.`, isError: false });
    } catch (error: unknown) {
      setStatus({
        message:
          error instanceof ExportError
            ? error.message
            : `Could not create the ${format}. Try again.`,
        isError: true,
      });
    }
    setIsExporting(false);
  };

  return (
    <Dialog onOpenChange={() => setStatus({ message: "", isError: false })}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="h-10 border-accent/30 bg-accent/5 hover:bg-accent/15 shadow-sm"
        >
          <Download size={16} className="mr-1.5 text-primary/80" />
          Export
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Export seating chart</DialogTitle>
          <DialogDescription>
            Download the whole chart as an image, or the guest list with table
            and seat numbers as a spreadsheet file.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button type="button" onClick={() => handleExport("PNG")}>
            <Download size={16} className="mr-1.5" /> Download PNG
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => handleExport("CSV")}
          >
            <Download size={16} className="mr-1.5" /> Download CSV
          </Button>
        </div>
        <p
          role="status"
          className={cn(
            "min-h-5 text-sm text-muted-foreground",
            status.isError &&
              "rounded-md border border-destructive bg-destructive/10 px-3 py-2 text-foreground",
          )}
        >
          {status.message}
        </p>
      </DialogContent>
    </Dialog>
  );
};

export type SaveStatus = "saved" | "saving" | "unsaved";

interface HeaderProps {
  totalGuests: number;
  onReset: () => void;
  onAddTable: () => void;
  onAddVenueElement: () => void;
  onAddVenueSpace: () => void;
  isVenueSpacePresent: boolean;
  isVenueSpaceLocked: boolean;
  onToggleVenueLock: () => void;
  onShowDisabledInfo: () => void;
  saveStatus: SaveStatus;
  onToggleMobileSidebar: () => void;
  isMobileSidebarOpen: boolean;
  attemptUnlock: (
    pin: string,
  ) => Promise<{ success: boolean; message?: string; keyStored?: boolean }>;
  /** This browser keeps the edit key, even if the server rejected it. */
  isKeyStored: boolean;
  /** Returns false if the user cancels. */
  onForgetKey: () => boolean;
  slug: string;
  /** The server has no venue for the slug yet, so its link opens nothing. */
  isLocalOnly: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  totalGuests,
  onReset,
  onAddTable,
  onAddVenueElement,
  onAddVenueSpace,
  isVenueSpacePresent,
  isVenueSpaceLocked,
  onToggleVenueLock,
  onShowDisabledInfo,
  saveStatus,
  onToggleMobileSidebar,
  isMobileSidebarOpen,
  attemptUnlock,
  slug,
  isLocalOnly,
  isKeyStored,
  onForgetKey,
}) => {
  const [eventTitle, setEventTitle] = useAtom(eventTitleAtom);
  const editMode = useAtomValue(editModeAtom);
  const venuePin = useAtomValue(venuePinAtom);
  const [pinEntry, setPinEntry] = useAtom(pinEntryAtom);
  const canUndo = useAtomValue(canUndoAtom);
  const canRedo = useAtomValue(canRedoAtom);
  const undo = useSetAtom(undoAtom);
  const redo = useSetAtom(redoAtom);
  const [isPinSubmitting, setIsPinSubmitting] = useState(false);
  const keyEntryRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleForgetKey = () => {
    // The dialog and its trigger are gone, so move the focus once it let go of it
    if (onForgetKey()) setTimeout(() => keyEntryRef.current?.focus());
  };

  // Update document title when eventTitle changes
  useEffect(() => {
    document.title = `${eventTitle} - Seating.Art`;
  }, [eventTitle]);

  const handleCopyLink = async () => {
    // Built from the slug, so nothing else in the address bar is shared
    const url = `${window.location.origin}/${encodeURIComponent(slug)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({
        title: "View-Only Link Copied",
        description: "People with this link can see the venue but not edit it.",
      });
    } catch {
      toast({
        title: "Link Not Copied",
        description: `Copy it yourself: ${url}`,
        variant: "destructive",
      });
    }
  };

  const handlePinUnlock = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!isEditCredential(pinEntry)) {
      toast({
        title: "Invalid Edit Key",
        description: "Enter the 22-character edit key or a 4-digit PIN.",
        variant: "destructive",
      });
      return;
    }
    setIsPinSubmitting(true);
    try {
      const result = await attemptUnlock(pinEntry);
      if (result.success) {
        toast({
          title: "Editing Unlocked",
          description: result.keyStored
            ? "You can now edit the canvas. This browser saves the key until you remove it under Edit key."
            : "You can now edit the canvas.",
          variant: "default",
        });
        setPinEntry("");
      } else {
        toast({
          title: "Editing Not Unlocked",
          description: result.message || "Incorrect edit key.",
          variant: "destructive",
        });
      }
    } catch (error: unknown) {
      toast({
        title: "Unlock Error",
        description: error instanceof Error ? error.message : "An unexpected error occurred.",
        variant: "destructive",
      });
    }
    setIsPinSubmitting(false);
  };

  return (
    <header className="relative bg-gradient-to-r from-card to-card/95 border-b border-border/40 shadow-sm px-4 sm:px-7 py-4 overflow-hidden">
      {/* Refined texture overlay */}
      <div className="absolute inset-0 texture-elegant pointer-events-none"></div>
      <div className="relative z-10 flex flex-wrap items-center justify-between">
        {/* Mobile Sidebar Toggle Button - visible only on small screens */}
        <div className="lg:hidden mr-2">
          {" "}
          {/* Container for the button, shows on <lg screens */}
          <Button
            variant="outline"
            size="icon"
            onClick={onToggleMobileSidebar}
            className="border-accent/30 bg-accent/5 hover:bg-accent/15 h-10 w-10 shadow-sm"
            aria-label="Toggle sidebar"
          >
            {isMobileSidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </Button>
        </div>

        {/* Item 1: Logo and app name */}
        <div className="flex-shrink-0 mr-3 sm:mr-4 flex items-center">
          {/* On small screens, only show Seating.Art, on sm+ show icon too */}
          <span className="hidden sm:inline-flex items-center justify-center mr-2 text-primary/80">
            <Armchair size={24} strokeWidth={1.5} />
          </span>
          <h1 className="text-xl sm:text-2xl font-medium text-card-foreground tracking-wide">
            Seating.Art
          </h1>
        </div>

        {/* Item 2: Controls (Add Buttons) - adjust margins if needed due to toggle button */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 order-3 lg:order-2 w-full lg:w-auto mt-3 lg:mt-0 justify-center lg:justify-start lg:mr-auto lg:ml-4">
          {editMode && (
            <div className="flex gap-1">
              <IconControl
                label="Undo"
                hint="Undo (Ctrl+Z)"
                icon={Undo2}
                disabled={!canUndo}
                onClick={undo}
              />
              <IconControl
                label="Redo"
                hint="Redo (Ctrl+Shift+Z)"
                icon={Redo2}
                disabled={!canRedo}
                onClick={redo}
              />
            </div>
          )}
          <TooltipProvider delayDuration={300}>
            {!isVenueSpacePresent ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={onAddVenueSpace}
                    className="border-secondary/40 bg-secondary/5 hover:bg-secondary/15 text-foreground transition-all font-medium shadow-sm"
                  >
                    <BookOpen className="mr-2" size={16} strokeWidth={1.5} />
                    Draw Event Space
                  </Button>
                </TooltipTrigger>
                <TooltipContent className="bg-card text-card-foreground border-border">
                  <p>First step: Add a Venue Space to define your event area</p>
                </TooltipContent>
              </Tooltip>
            ) : (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      tabIndex={0}
                      onClick={
                        !isVenueSpacePresent ? onShowDisabledInfo : undefined
                      }
                    >
                      <Button
                        size="sm"
                        onClick={onAddTable}
                        disabled={!isVenueSpacePresent}
                        className="bg-primary/90 hover:bg-primary text-primary-foreground transition-all shadow-sm font-medium dark:glow-subtle"
                      >
                        <Utensils
                          className="mr-2"
                          size={16}
                          strokeWidth={1.5}
                        />
                        Add Table
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="bg-card text-card-foreground border-border">
                    <p>Add a new table with seats for guests</p>
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      tabIndex={0}
                      onClick={
                        !isVenueSpacePresent ? onShowDisabledInfo : undefined
                      }
                    >
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={onAddVenueElement}
                        disabled={!isVenueSpacePresent}
                        className="border-accent/40 bg-accent/5 hover:bg-accent/15 text-accent-foreground transition-all font-medium shadow-sm"
                      >
                        <Armchair
                          className="mr-2"
                          size={16}
                          strokeWidth={1.5}
                        />
                        Add Custom Element
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="bg-card text-card-foreground border-border">
                    <p>
                      Add decorative elements like dance floors, bars, or other
                      venue features
                    </p>
                  </TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={onToggleVenueLock}
                      className="bg-secondary/80 hover:bg-secondary text-secondary-foreground transition-all font-medium shadow-sm"
                    >
                      {isVenueSpaceLocked ? (
                        <>
                          <Unlock
                            className="mr-2"
                            size={16}
                            strokeWidth={1.5}
                          />{" "}
                          Unlock Space
                        </>
                      ) : (
                        <>
                          <Lock className="mr-2" size={16} strokeWidth={1.5} />{" "}
                          Lock Space
                        </>
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent className="bg-card text-card-foreground border-border">
                    <p>
                      {isVenueSpaceLocked
                        ? "Allow editing of the venue space"
                        : "Prevent accidental changes to venue space"}
                    </p>
                  </TooltipContent>
                </Tooltip>
              </>
            )}
          </TooltipProvider>
        </div>

        {/* Item 3: Middle section - Event Title */}
        <div className="flex-grow max-w-[18rem] mr-2 ml-2 hidden md:block lg:order-3">
          <Input
            value={eventTitle}
            onChange={(e) => setEventTitle(e.target.value)}
            className="h-10 bg-card/60 border-border/30 focus:border-primary/50 focus:bg-card/80 text-xl font-bold text-center"
            placeholder="Enter Event Title"
            aria-label="Event Title"
            disabled={!editMode}
          />
        </div>

        {/* Right section - Stats and actions - ensure this section doesn't cause overflow with new button */}
        <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3 order-2 lg:order-4">
          {/* Save Status Indicator */}
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <div
                  className={cn(
                    "flex items-center rounded-md px-4 py-1.5 min-w-24 text-sm font-medium shadow-sm",
                    saveStatus === "saved" &&
                      "bg-muted/30 text-muted-foreground border border-muted",
                    saveStatus === "saving" &&
                      "bg-accent/40 text-accent-foreground",
                    saveStatus === "unsaved" &&
                      "bg-secondary/20 text-secondary-foreground",
                  )}
                >
                  {saveStatus === "saved" ? (
                    <>
                      <Check className="mr-1.5" size={16} strokeWidth={2} />{" "}
                      Saved
                    </>
                  ) : saveStatus === "saving" ? (
                    <>
                      <svg
                        className="mr-1.5 animate-spin h-4 w-4"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        ></circle>
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        ></path>
                      </svg>
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="mr-1.5" size={16} strokeWidth={1.5} />{" "}
                      Unsaved
                    </>
                  )}
                </div>
              </TooltipTrigger>
              <TooltipContent className="bg-card text-card-foreground border-border">
                <p>
                  {saveStatus === "saved"
                    ? "All changes are saved"
                    : saveStatus === "saving"
                      ? "Saving changes..."
                      : "Your latest changes are not on the server yet"}
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <IconControl
            label="Copy view-only link"
            hint={
              isLocalOnly
                ? "Save this venue to the server before you share it"
                : "Copy view-only link"
            }
            icon={Link2}
            disabled={isLocalOnly}
            onClick={handleCopyLink}
          />

          <ExportDialog slug={slug} />

          {/* Edit key display or entry */}
          {editMode && venuePin ? (
            <EditKeyDialog
              editKey={venuePin}
              isLocalOnly={isLocalOnly}
              isKeyStored={isKeyStored}
              onForgetKey={handleForgetKey}
            />
          ) : !editMode ? (
            <form
              onSubmit={handlePinUnlock}
              className="flex items-center space-x-1.5"
            >
              <Input
                ref={keyEntryRef}
                type="password"
                autoComplete="off"
                placeholder="Edit key"
                value={pinEntry}
                onChange={(e) => setPinEntry(e.target.value.trim())}
                className="h-10 w-32 sm:w-40 bg-card/60 border-border/30 focus:border-primary/50 focus:bg-card/80 font-mono"
                aria-label="Enter edit key or 4-digit PIN to edit"
                disabled={isPinSubmitting}
              />
              <Button
                variant="outline"
                size="default"
                type="submit"
                disabled={isPinSubmitting || !pinEntry}
                className="h-10 shadow-sm border-primary/50 text-primary hover:bg-primary/5 hover:text-primary"
              >
                {isPinSubmitting ? (
                  <>
                    <svg
                      className="mr-1.5 animate-spin h-4 w-4"
                      xmlns="http://www.w3.org/2000/svg"
                      fill="none"
                      viewBox="0 0 24 24"
                    >
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                      ></circle>
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                      ></path>
                    </svg>
                    Unlocking...
                  </>
                ) : (
                  <>
                    <Unlock size={16} className="mr-1.5" /> Unlock
                  </>
                )}
              </Button>
            </form>
          ) : null}
          {!editMode && isKeyStored && (
            <IconControl
              label="Forget saved edit key"
              hint="Forget the edit key saved in this browser"
              icon={Trash2}
              disabled={isPinSubmitting}
              onClick={handleForgetKey}
            />
          )}

          <div className="bg-card/80 backdrop-blur-sm border border-border/30 rounded-lg px-4 py-2.5 shadow-sm transition-all hover:shadow-md">
            <div className="flex items-center">
              <Users
                size={18}
                className="mr-2 text-primary/80"
                strokeWidth={1.5}
              />
              <span className="font-medium text-foreground/90">
                {totalGuests} {totalGuests === 1 ? "Guest" : "Guests"}
              </span>
            </div>
          </div>

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="destructive"
                  onClick={onReset}
                  className="bg-destructive/90 hover:bg-destructive text-destructive-foreground py-2.5 font-medium shadow-sm transition-all duration-300"
                >
                  <RotateCcw size={16} className="mr-2" strokeWidth={1.5} />
                  Reset
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p>Clear the canvas and start fresh</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <ThemeToggle />
        </div>

        {/* Event Title for smaller screens (md:hidden ensures it does not overlap with the md:block version) */}
        <div className="w-full mt-3 md:hidden order-5">
          <Input
            value={eventTitle}
            onChange={(e) => setEventTitle(e.target.value)}
            className="h-10 bg-card/60 border-border/30 focus:border-primary/50 focus:bg-card/80 text-xl font-bold text-center"
            placeholder="Enter Event Title"
            aria-label="Event Title"
            disabled={!editMode}
          />
        </div>
      </div>
    </header>
  );
};
