import React, { useState, useEffect } from "react";
import { useAtom, useSetAtom } from "jotai";
import { renameModalStateAtom, renameElementAtom } from "../lib/atoms";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose, // Use DialogClose for cancel
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";

export const RenameElementModal = () => {
  const [modalState, setModalState] = useAtom(renameModalStateAtom);
  const renameElement = useSetAtom(renameElementAtom);
  const { toast } = useToast();
  const [newTitle, setNewTitle] = useState("");
  const [isReserved, setIsReserved] = useState(false);

  useEffect(() => {
    setIsReserved(false);
    if (modalState.isOpen && modalState.currentTitle) {
      setNewTitle(modalState.currentTitle);
    } else {
      setNewTitle(""); // Reset on open without title or on close
    }
  }, [modalState.isOpen, modalState.currentTitle]);

  const handleClose = () => {
    setModalState({ isOpen: false, elementId: null, currentTitle: null });
  };

  const handleSave = () => {
    if (!modalState.elementId) return;

    const result = renameElement(modalState.elementId, newTitle);
    if (result === "reserved") {
      setIsReserved(true);
      return;
    }
    if (result !== "ok") {
      toast({
        title: "Element Not Renamed",
        description:
          result === "view-only"
            ? "Cannot rename elements while in view-only mode."
            : "This element no longer exists.",
        variant: "destructive",
      });
    }

    handleClose(); // Close modal after saving
  };

  // Prevent closing via overlay click if needed, but usually fine
  // const handleOpenChange = (open: boolean) => {
  //   if (!open) {
  //      handleClose();
  //   }
  // };

  return (
    <Dialog open={modalState.isOpen} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Rename Element</DialogTitle>
          <DialogDescription>
            Enter a new title for the selected venue element.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid grid-cols-4 items-center gap-4">
            <Label htmlFor="element-title" className="text-right">
              Title
            </Label>
            <Input
              id="element-title"
              value={newTitle}
              onChange={(e) => {
                setNewTitle(e.target.value);
                setIsReserved(false);
              }}
              className="col-span-3"
              aria-invalid={isReserved}
              aria-describedby={isReserved ? "element-title-error" : undefined}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
              }} // Save on Enter
            />
            {isReserved && (
              <p
                id="element-title-error"
                role="alert"
                className="col-span-3 col-start-2 text-sm text-destructive"
              >
                "Venue Space" is reserved. Choose another title.
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              Cancel
            </Button>
          </DialogClose>
          <Button type="button" onClick={handleSave}>
            Save changes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
