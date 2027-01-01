import React, { useState, useEffect } from "react";
import { useAtom, useSetAtom, useAtomValue } from "jotai";
import {
  modalStateAtom,
  guestsAtom,
  editModeAtom,
  saveChairGuestAtom,
} from "@/lib/atoms";
import { useToast } from "@/components/ui/use-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Trash2 } from "lucide-react";

export const GuestAssignmentModal = () => {
  const [modalState, setModalState] = useAtom(modalStateAtom);
  const [guests, setGuests] = useAtom(guestsAtom);
  const editMode = useAtomValue(editModeAtom);
  const saveChairGuest = useSetAtom(saveChairGuestAtom);
  const { toast } = useToast();

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");

  // Effect to load guest data when modal opens with an existing guestId
  useEffect(() => {
    if (modalState.isOpen && modalState.guestId) {
      const existingGuest = guests.find((g) => g.id === modalState.guestId);
      if (existingGuest) {
        setFirstName(existingGuest.firstName);
        setLastName(existingGuest.lastName);
      } else {
        // Guest ID existed but guest not found? Clear fields.
        console.warn(`Guest with ID ${modalState.guestId} not found.`);
        setFirstName("");
        setLastName("");
      }
    } else if (modalState.isOpen) {
      // Modal opened for an empty chair
      setFirstName("");
      setLastName("");
    }
    // Reset fields when modal closes
    if (!modalState.isOpen) {
      setFirstName("");
      setLastName("");
    }
  }, [modalState.isOpen, modalState.guestId, guests]);

  const handleClose = () => {
    setModalState((prev) => ({
      ...prev,
      isOpen: false,
      chairId: null,
      guestId: null,
    }));
  };

  const handleSave = () => {
    if (!modalState.chairId) return; // Should not happen if modal is open

    const trimmedFirstName = firstName.trim();
    const trimmedLastName = lastName.trim();

    // If both fields are empty, treat as removal
    if (!trimmedFirstName && !trimmedLastName) {
      handleRemove();
      return;
    }

    const result = saveChairGuest({
      chairId: modalState.chairId,
      guestId: modalState.guestId,
      firstName: trimmedFirstName,
      lastName: trimmedLastName,
    });
    if (result !== "ok") {
      toast({
        title: "Guest Not Saved",
        description:
          result === "occupied"
            ? "Another guest is already in this seat."
            : result === "view-only"
              ? "Cannot assign guests while in view-only mode."
              : "This seat or guest has changed. Select the seat again.",
        variant: "destructive",
      });
    }

    handleClose();
  };

  const handleRemove = () => {
    if (!modalState.guestId || !editMode) {
      // Can only remove if a guest exists and the venue is editable
      handleClose(); // Close if trying to remove on empty chair
      return;
    }

    setGuests((prevGuests) =>
      prevGuests.filter((g) => g.id !== modalState.guestId),
    );
    handleClose();
  };

  // Determine if we're editing a guest (vs. adding a new one)
  const isEditingExistingGuest = Boolean(modalState.guestId);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      handleSave();
    }
  };

  return (
    <Dialog open={modalState.isOpen} onOpenChange={handleClose} modal={true}>
      <DialogContent className="sm:max-w-[425px] bg-card border border-border/60 shadow-md relative overflow-hidden fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        {/* Paper texture overlay */}
        <div className="absolute inset-0 texture-paper-light texture-paper-dark opacity-60 pointer-events-none"></div>

        <div className="relative z-10">
          <DialogHeader>
            <DialogTitle className="text-xl font-serif text-card-foreground">
              {modalState.guestId ? "Edit Guest" : "Assign Guest"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Enter the guest's name for this seat.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label
                htmlFor="firstName"
                className="text-right text-card-foreground font-medium"
              >
                First Name
              </Label>
              <Input
                id="firstName"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="col-span-3 bg-card border-border focus:border-primary focus:ring-primary"
                placeholder="e.g. Jane"
                onKeyDown={handleKeyDown}
              />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label
                htmlFor="lastName"
                className="text-right text-card-foreground font-medium"
              >
                Last Name
              </Label>
              <Input
                id="lastName"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="col-span-3 bg-card border-border focus:border-primary focus:ring-primary"
                placeholder="e.g. Doe"
                onKeyDown={handleKeyDown}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 flex flex-wrap">
            {isEditingExistingGuest && (
              <Button
                variant="destructive"
                onClick={handleRemove}
                className="bg-destructive/85 hover:bg-destructive text-destructive-foreground transition-colors mr-auto flex gap-1.5 items-center"
              >
                <Trash2 size={16} strokeWidth={1.5} />
                Remove Guest
              </Button>
            )}
            <Button
              variant="outline"
              onClick={handleClose}
              className="border-accent bg-accent/10 hover:bg-accent/20 text-accent-foreground transition-colors"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSave}
              className="bg-primary hover:bg-primary/90 text-primary-foreground transition-colors"
            >
              Save Guest
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
};
