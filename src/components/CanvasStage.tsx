import React, { useRef, useState, useEffect, useCallback } from "react";
import { useParams } from "react-router-dom";
import { Stage, Layer } from "react-konva";
import Konva from "konva"; // Import Konva namespace
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import {
  selectedShapeIdAtom,
  venueSpaceShapeAtomsAtom,
  isPanningAtom,
  baseShapesAtom,
  hoveredGuestIdAtom,
  stageScaleAtom,
  venueSpaceLockedAtom,
  deleteSelectedShapeAtom,
  editModeAtom,
  undoAtom,
  redoAtom,
} from "../lib/atoms";
import { stageAtom } from "../lib/stageAtom";
import { PrimitiveAtom, type Getter } from "jotai"; // Import atom types
import { useAtomCallback } from "jotai/utils";
import { ElementRect } from "./ElementRect"; // Import ElementRect
import { TableCircle } from "./TableCircle"; // Import TableCircle
import { Shape } from "../lib/atoms"; // Correct path
import {
  historyShortcut,
  isDeleteShortcut,
  isVenueSpace,
} from "../utils/venueUtils";
import { Button } from "@/components/ui/button";
import { ZoomIn, ZoomOut, Maximize } from "lucide-react";
import {
  Tooltip,
  TooltipProvider,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CanvasTipsOverlay } from "./CanvasTipsOverlay"; // <-- ADD THIS IMPORT

// Define props if needed later
interface CanvasStageProps {
  // Accept the array of individual shape atoms
  shapeAtoms: PrimitiveAtom<Shape>[];
  // Add registerRef function signature to props if passing down from parent
  // registerRef: (guestId: string | null, node: Konva.Group | null) => void;
}

// Venue filter component
const VenueElementRenderer: React.FC<{
  shapeAtom: PrimitiveAtom<Shape>;
}> = ({ shapeAtom }) => {
  const shape = useAtomValue(shapeAtom);

  if (shape.type !== "venue" || isVenueSpace(shape)) {
    return null;
  }

  return (
    <ElementRect key={`venue-element-${shape.id}`} shapeAtom={shapeAtom} />
  );
};

export const CanvasStage: React.FC<CanvasStageProps> = ({ shapeAtoms }) => {
  const stageRef = useRef<Konva.Stage>(null);
  const setStage = useSetAtom(stageAtom);
  // Stable ref callback. It gets null on unmount, which clears both.
  const registerStage = useCallback(
    (stage: Konva.Stage | null) => {
      stageRef.current = stage;
      setStage(stage);
    },
    [setStage],
  );
  const containerRef = useRef<HTMLDivElement>(null); // Ref for the container div
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 }); // State for dynamic size
  const [stagePos, setStagePos] = useState({ x: 0, y: 0 });
  const [stageInternalScale, setStageInternalScale] = useState(1); // Renamed to avoid conflict, used for local calculations
  const setGlobalStageScale = useSetAtom(stageScaleAtom); // Setter for the global atom
  const setSelectedShapeId = useSetAtom(selectedShapeIdAtom);
  const deleteSelectedShape = useSetAtom(deleteSelectedShapeAtom);
  const editMode = useAtomValue(editModeAtom);
  const undo = useSetAtom(undoAtom);
  const redo = useSetAtom(redoAtom);
  const [isPanning, setIsPanning] = useAtom(isPanningAtom);
  const [isAltPressed, setIsAltPressed] = useState(false);
  const [isMouseDownOnStage, setIsMouseDownOnStage] = useState(false);
  const hoveredGuestId = useAtomValue(hoveredGuestIdAtom);
  const { slug } = useParams<{ slug?: string }>();
  const lastFitRef = useRef(""); // Venue and container size the view was last fitted to
  const isVenueLocked = useAtomValue(venueSpaceLockedAtom); // Get venue lock state

  // Ref map for chair groups, keyed by guestId
  const chairRefs = useRef<Record<string, Konva.Group>>({});

  // Callback to register/unregister chair refs
  const registerChairRef = useCallback(
    (guestId: string | null, node: Konva.Group | null) => {
      if (guestId) {
        // Only register if guestId is present
        if (node) {
          chairRefs.current[guestId] = node;
        } else {
          // Node unmounted, remove from refs
          delete chairRefs.current[guestId];
        }
      }
    },
    [],
  ); // Empty dependency array as it doesn't depend on component state/props

  // Get the derived atom values
  const venueSpaceAtoms = useAtomValue(venueSpaceShapeAtomsAtom);
  const hasShapes = useAtomValue(baseShapesAtom).length > 0;

  // Function to fit all content in view
  // Reads shapes on call so its identity, and the effects using it, survive edits
  const fitToView = useCallback(
    (get: Getter) => {
      const baseShapes = get(baseShapesAtom);
      const stage = stageRef.current;
      if (!stage) return;

      // Skip if no shapes
      if (baseShapes.length === 0) return;

      // Calculate bounding box of all shapes
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      // Check each shape to find the overall bounding box
      baseShapes.forEach((shape) => {
        if (shape.type === "venue") {
          // For venue elements (rectangles)
          const left = shape.x;
          const top = shape.y;
          const right = shape.x + shape.width;
          const bottom = shape.y + shape.height;

          minX = Math.min(minX, left);
          minY = Math.min(minY, top);
          maxX = Math.max(maxX, right);
          maxY = Math.max(maxY, bottom);
        } else if (shape.type === "table") {
          // For tables (circles)
          const left = shape.x - shape.radius;
          const top = shape.y - shape.radius;
          const right = shape.x + shape.radius;
          const bottom = shape.y + shape.radius;

          minX = Math.min(minX, left);
          minY = Math.min(minY, top);
          maxX = Math.max(maxX, right);
          maxY = Math.max(maxY, bottom);
        }
      });

      // Add padding
      const padding = 50;
      minX -= padding;
      minY -= padding;
      maxX += padding;
      maxY += padding;

      // Calculate content dimensions
      const contentWidth = maxX - minX;
      const contentHeight = maxY - minY;

      // Calculate available viewport dimensions
      const stageWidth = stage.width();
      const stageHeight = stage.height();

      // Calculate scale to fit content
      const scaleX = stageWidth / contentWidth;
      const scaleY = stageHeight / contentHeight;
      const scale = Math.min(scaleX, scaleY, 1); // Don't zoom in beyond 100%

      // Calculate position to center content
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;

      const newPos = {
        x: stageWidth / 2 - centerX * scale,
        y: stageHeight / 2 - centerY * scale,
      };

      // Apply new scale and position
      setStageInternalScale(scale);
      setGlobalStageScale(scale);
      setStagePos(newPos);
    },
    [setGlobalStageScale],
  );
  const fitContentToView = useAtomCallback(fitToView);

  // Track the container size
  useEffect(() => {
    const containerElement = containerRef.current;
    if (!containerElement) return;
    const updateSize = () => {
      const { clientWidth: width, clientHeight: height } = containerElement;
      setStageSize((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height },
      );
    };

    updateSize();
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(containerElement);
    return () => resizeObserver.disconnect();
  }, []);

  // Fit once per loaded venue and again when the container actually resizes, never on edits
  useEffect(() => {
    const { width, height } = stageSize;
    const fitKey = `${slug}|${width}x${height}`;
    if (!hasShapes || !width || !height || lastFitRef.current === fitKey)
      return;
    // Wait for the stage to render at its new size
    const timer = setTimeout(() => {
      lastFitRef.current = fitKey;
      fitContentToView();
    }, 100);
    return () => clearTimeout(timer);
  }, [slug, hasShapes, stageSize, fitContentToView]);

  // Effect to listen for key presses (Alt and Delete)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        setIsAltPressed(true);
        e.preventDefault(); // Prevent browser menu focus
      } else if (isDeleteShortcut(e)) {
        if (deleteSelectedShape()) e.preventDefault();
      } else if (editMode && historyShortcut(e)) {
        e.preventDefault(); // Ctrl+Y also opens the history page in some browsers
        // Dropping or resizing a shape would overwrite the restored state
        if (Konva.isDragging() || Konva.Transformer.isTransforming()) return;
        if (historyShortcut(e) === "undo") undo();
        else redo();
      } else if (e.key === "0" && (e.ctrlKey || e.metaKey)) {
        // Ctrl+0 (or Cmd+0 on Mac) to fit content to view
        e.preventDefault();
        fitContentToView();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") {
        setIsAltPressed(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);

    // Add blur listener to reset alt state if window loses focus
    const handleBlur = () => setIsAltPressed(false);
    window.addEventListener("blur", handleBlur);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [deleteSelectedShape, editMode, undo, redo, fitContentToView]);

  // Effect to update cursor styles based on interaction state
  useEffect(() => {
    const container = stageRef.current?.container();
    if (!container) return;

    if (isPanning) {
      container.style.cursor = "grabbing";
    } else if (isAltPressed) {
      container.style.cursor = "grab";
    } else if (isMouseDownOnStage) {
      container.style.cursor = "move";
    } else {
      container.style.cursor = "default";
    }
  }, [isPanning, isAltPressed, isMouseDownOnStage]);

  const handleWheel = (e: Konva.KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();

    const scaleBy = 1.05;
    const stage = stageRef.current;
    if (!stage) return;

    const oldScale = stage.scaleX();
    const pointer = stage.getPointerPosition();

    if (!pointer) return;

    const mousePointTo = {
      x: (pointer.x - stage.x()) / oldScale,
      y: (pointer.y - stage.y()) / oldScale,
    };

    // How to scale? Zoom in? Or zoom out?
    const direction = e.evt.deltaY > 0 ? -1 : 1;

    // Apply scaling
    let newScale = direction > 0 ? oldScale * scaleBy : oldScale / scaleBy;

    // Clamp scale
    newScale = Math.max(0.1, Math.min(newScale, 10)); // Min 0.1x, Max 10x zoom

    setStageInternalScale(newScale);
    setGlobalStageScale(newScale);

    const newPos = {
      x: pointer.x - mousePointTo.x * newScale,
      y: pointer.y - mousePointTo.y * newScale,
    };
    setStagePos(newPos);
  };

  const handleStageMouseDown = (e: Konva.KonvaEventObject<MouseEvent>) => {
    if (e.target !== stageRef.current) return;

    setIsMouseDownOnStage(true);

    if (!isVenueLocked) {
      // If venue space is UNLOCKED
      // Do not deselect. If alt is pressed, allow panning.
      if (isAltPressed) {
        setIsPanning(true);
        stageRef.current?.startDrag();
        e.evt.preventDefault();
      }
      return;
    }

    // Original logic for when venue space is LOCKED:
    setSelectedShapeId(null);

    if (isAltPressed) {
      setIsPanning(true);
      stageRef.current?.startDrag();
      e.evt.preventDefault();
    }
  };

  const handleStageMouseUp = (e: Konva.KonvaEventObject<MouseEvent>) => {
    setIsMouseDownOnStage(false);

    if (isPanning) {
      setIsPanning(false);
      stageRef.current?.stopDrag();
      const finalPos = stageRef.current?.position();
      if (finalPos) setStagePos(finalPos);
    }
  };

  const handleStageMouseLeave = (e: Konva.KonvaEventObject<MouseEvent>) => {
    setIsMouseDownOnStage(false);

    if (isPanning) {
      setIsPanning(false);
      stageRef.current?.stopDrag();
      const finalPos = stageRef.current?.position();
      if (finalPos) setStagePos(finalPos);
    }
  };

  return (
    <div
      ref={containerRef}
      className="relative rounded-lg overflow-hidden border border-border/40 shadow-md h-full"
    >
      {/* Canvas background with texture */}
      <div className="absolute inset-0 bg-background texture-paper-light texture-paper-dark opacity-90 pointer-events-none"></div>
      {/* Help indicator */}
      {isAltPressed && (
        <div className="absolute top-3 right-3 bg-card/90 text-foreground/80 text-xs py-1 px-3 rounded-full shadow-md z-20 flex items-center border border-border/40">
          <span className="mr-1">🖱️</span> Panning Mode
        </div>
      )}
      {/* Conditionally render Stage only when dimensions are known and valid */}
      {stageSize.width > 0 && stageSize.height > 0 ? (
        <Stage
          ref={registerStage}
          width={stageSize.width}
          height={stageSize.height}
          onWheel={handleWheel}
          onMouseDown={handleStageMouseDown}
          onMouseUp={handleStageMouseUp}
          onMouseLeave={handleStageMouseLeave}
          x={stagePos.x}
          y={stagePos.y}
          scaleX={stageInternalScale}
          scaleY={stageInternalScale}
          style={{
            backgroundColor: "transparent",
            position: "relative",
            zIndex: 10,
          }}
        >
          {/* First layer: Venue elements (background) */}
          <Layer name="venue-layer">
            {/* Render venue space shapes */}
            {venueSpaceAtoms.map((shapeAtom) => (
              <ElementRect
                key={`venue-space-${shapeAtom.toString()}`}
                shapeAtom={shapeAtom}
              />
            ))}

            {/* Render other venue elements using the specialized component */}
            {shapeAtoms.map((shapeAtom) => (
              <VenueElementRenderer
                key={`venue-filter-${shapeAtom.toString()}`}
                shapeAtom={shapeAtom}
              />
            ))}
          </Layer>

          {/* Second layer: Tables and chairs (always on top) */}
          <Layer name="tables-layer">
            {shapeAtoms.map((shapeAtom) => (
              // Renders nothing for shapes that are not tables
              <TableCircle
                key={`table-${shapeAtom.toString()}`}
                shapeAtom={shapeAtom}
                highlightedGuestId={hoveredGuestId}
                registerRef={registerChairRef} // Pass down register function
              />
            ))}
          </Layer>

          {/* Third Layer: Tooltip (always on top) */}
          {/* <TooltipLayer /> */}
        </Stage>
      ) : (
        // Optional: Show a loader or a placeholder while waiting for size
        <div className="w-full h-full flex items-center justify-center">
          <p>Loading Canvas...</p>
        </div>
      )}
      {/* Subtle border decoration */}
      <div className="absolute bottom-0 left-0 right-0 h-1 bg-gradient-to-r from-primary/20 via-accent/30 to-primary/20 pointer-events-none"></div>
      {/* Zoom controls */}
      <div className="absolute top-3 left-3 flex flex-col gap-2 z-20">
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="w-8 h-8 bg-card/80 border-border/40 hover:bg-card shadow-sm"
                onClick={fitContentToView}
              >
                <Maximize size={16} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p>
                Fit all content to view{" "}
                <span className="text-xs opacity-75 ml-1">(Ctrl+0)</span>
              </p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>
      {/* Zoom indicator */}
      <div className="absolute bottom-3 right-3 bg-card/80 text-foreground/80 text-xs py-1 px-2 rounded shadow-sm z-20 border border-border/30">
        {Math.round(stageInternalScale * 100)}%
      </div>
      {/* Delete key help indicator (REMOVED - integrated into CanvasTipsOverlay) */}
      {/* 
      {selectedShapeId && (
        <div className="absolute bottom-3 left-3 bg-card/80 text-foreground/80 text-xs py-1 px-3 rounded shadow-sm z-20 border border-border/30 flex items-center">
          <span className="mr-1.5">Press</span> 
          <kbd className="px-1.5 py-0.5 rounded bg-muted/80 text-xs shadow-sm mx-1">Delete</kbd> 
          <span>to remove selected element</span>
        </div>
      )}
      */}
      {/* Canvas Tips Overlay */}
      <CanvasTipsOverlay /> {/* <-- Removed isElementSelected prop */}
    </div>
  );
};
