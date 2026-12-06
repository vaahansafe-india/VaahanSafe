"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { VaahanIcon } from "@vaahansafe/icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@vaahansafe/ui/components/dialog";

export type ReportPhoto = {
  id: string;
  file: File;
  width: number;
  height: number;
};

const acceptPhotos = "image/jpeg,image/png,image/webp";
export const MAX_REPORT_PHOTOS = 3;
const maxZoom = 4;

function PhotoImage({
  file,
  alt,
  turns = 0,
}: {
  file: File;
  alt: string;
  turns?: number;
}) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      draggable={false}
      style={{ rotate: `${turns * 90}deg` }}
    />
  ) : null;
}

function PhotoStage({
  photo,
  index,
  zoom,
  turns,
}: {
  photo: ReportPhoto;
  index: number;
  zoom: number;
  turns: number;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: element.clientWidth, height: element.clientHeight });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const [width, height] =
    turns % 2 ? [photo.height, photo.width] : [photo.width, photo.height];
  const scale = Math.min(size.width / width, size.height / height) * zoom;

  useEffect(() => {
    const element = stage.current;
    if (element) {
      element.scrollLeft = (element.scrollWidth - element.clientWidth) / 2;
      element.scrollTop = (element.scrollHeight - element.clientHeight) / 2;
    }
  }, [photo, width, height, scale]);

  return (
    <div
      ref={stage}
      tabIndex={0}
      role="region"
      aria-label="Photo viewing area"
      className="qr-photo-stage"
    >
      <div
        className="qr-photo-canvas"
        style={{ width: width * scale, height: height * scale }}
      >
        <div
          className="qr-photo-frame"
          style={{ width: photo.width * scale, height: photo.height * scale }}
        >
          <PhotoImage
            file={photo.file}
            alt={`Report photo ${index + 1}`}
            turns={turns}
          />
        </div>
      </div>
    </div>
  );
}

export function ReportPhotos({
  photos,
  disabled,
  preparing,
  error,
  onPick,
  onRemove,
}: {
  photos: ReportPhoto[];
  disabled: boolean;
  preparing: boolean;
  error: string;
  onPick: (files: FileList | null, replaceId?: string) => void;
  onRemove: (id: string) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>();
  const [zoom, setZoom] = useState(1);
  const [turns, setTurns] = useState(0);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  const index = photos.findIndex(({ id }) => id === selectedId);
  const selected = photos[index];

  function showPhoto(id: string | undefined) {
    setSelectedId(id);
    setZoom(1);
    setTurns(0);
  }

  function navigate(offset: number) {
    const next = photos[index + offset];
    if (next) showPhoto(next.id);
  }

  function changeZoom(delta: number) {
    setZoom((value) => Math.min(maxZoom, Math.max(1, value + delta)));
  }

  function handleKeys(event: KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const panning =
      zoom > 1 &&
      (event.target as HTMLElement).classList.contains("qr-photo-stage");
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowRight":
        if (panning) return;
        event.preventDefault();
        navigate(event.key === "ArrowLeft" ? -1 : 1);
        break;
      case "+":
      case "-":
        event.preventDefault();
        changeZoom(event.key === "+" ? 0.5 : -0.5);
        break;
    }
  }

  return (
    <section
      className="qr-photo-attachments"
      aria-labelledby={headingId}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3
          id={headingId}
          ref={heading}
          tabIndex={-1}
          className="text-sm font-semibold"
        >
          Photos{" "}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </h3>
        <span className="text-xs text-muted-foreground" aria-live="polite">
          {photos.length} of {MAX_REPORT_PHOTOS} added
        </span>
      </div>
      {photos.length < MAX_REPORT_PHOTOS && (
        <div className="qr-photo-actions">
          <label className="qr-action qr-action-secondary qr-photo-picker">
            <VaahanIcon name="camera" size={18} /> Camera
            <input
              type="file"
              aria-label="Take photo"
              accept={acceptPhotos}
              capture="environment"
              disabled={disabled}
              onChange={(event) => {
                onPick(event.target.files);
                event.target.value = "";
              }}
              className="sr-only"
            />
          </label>
          <label className="qr-action qr-action-secondary qr-photo-picker">
            <VaahanIcon name="add" size={18} /> Add photos
            <input
              type="file"
              aria-label="Choose photos"
              accept={acceptPhotos}
              multiple
              disabled={disabled}
              onChange={(event) => {
                onPick(event.target.files);
                event.target.value = "";
              }}
              className="sr-only"
            />
          </label>
        </div>
      )}
      {preparing && !selected && (
        <p role="status" className="text-xs text-muted-foreground">
          Preparing photos…
        </p>
      )}
      {error && !selected && (
        <p role="alert" className="qr-form-error">
          {error}
        </p>
      )}
      {photos.length > 0 ? (
        <div className="qr-photo-gallery" aria-label="Attached report photos">
          {photos.map((photo, position) => (
            <button
              type="button"
              key={photo.id}
              aria-label={`Open photo ${position + 1}`}
              className="qr-photo-tile"
              onClick={(event) => {
                trigger.current = event.currentTarget;
                showPhoto(photo.id);
              }}
            >
              <span className="qr-photo-thumbnail">
                <PhotoImage file={photo.file} alt="" />
              </span>
              <span className="qr-photo-caption">
                Photo {position + 1} <VaahanIcon name="fullscreen" size={15} />
              </span>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-muted-foreground">
          JPEG, PNG or WebP, up to 15 MB each. Avoid faces and identity
          documents.
        </p>
      )}

      <Dialog
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) showPhoto(undefined);
        }}
      >
        <DialogContent
          className="qr-safety-dialog qr-photo-viewer"
          onKeyDown={handleKeys}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = trigger.current?.isConnected
              ? trigger.current
              : heading.current;
            target?.focus({ preventScroll: true });
          }}
        >
          <header className="qr-photo-viewer-header">
            <DialogTitle className="font-serif text-2xl">
              Photo preview
            </DialogTitle>
            <DialogDescription aria-live="polite">
              {index + 1} of {photos.length}
            </DialogDescription>
          </header>
          {selected && (
            <>
              <PhotoStage
                photo={selected}
                index={index}
                zoom={zoom}
                turns={turns}
              />
              <div className="qr-photo-toolbar">
                <div
                  className="qr-photo-control-group"
                  role="group"
                  aria-label="Photo navigation"
                >
                  <button
                    type="button"
                    className="qr-action qr-action-secondary"
                    aria-label="Previous photo"
                    disabled={index === 0}
                    onClick={() => navigate(-1)}
                  >
                    <VaahanIcon name="chevron-left" size={18} />
                  </button>
                  <button
                    type="button"
                    className="qr-action qr-action-secondary"
                    aria-label="Next photo"
                    disabled={index === photos.length - 1}
                    onClick={() => navigate(1)}
                  >
                    <VaahanIcon name="chevron-right" size={18} />
                  </button>
                </div>
                <div
                  className="qr-photo-control-group"
                  role="group"
                  aria-label="Preview controls"
                >
                  <button
                    type="button"
                    className="qr-action qr-action-secondary"
                    aria-label="Zoom out"
                    title="Zoom out"
                    disabled={zoom === 1}
                    onClick={() => changeZoom(-0.5)}
                  >
                    <VaahanIcon name="zoom-out" size={18} />
                  </button>
                  <button
                    type="button"
                    className="qr-action qr-action-secondary"
                    aria-label="Fit photo"
                    title="Fit photo"
                    disabled={zoom === 1}
                    onClick={() => setZoom(1)}
                  >
                    {zoom === 1 ? "Fit" : `${Math.round(zoom * 100)}%`}
                  </button>
                  <button
                    type="button"
                    className="qr-action qr-action-secondary"
                    aria-label="Zoom in"
                    title="Zoom in"
                    disabled={zoom === maxZoom}
                    onClick={() => changeZoom(0.5)}
                  >
                    <VaahanIcon name="zoom-in" size={18} />
                  </button>
                  <button
                    type="button"
                    className="qr-action qr-action-secondary"
                    aria-label="Rotate preview"
                    title="Rotate preview"
                    onClick={() => setTurns((value) => (value + 1) % 4)}
                  >
                    Rotate
                  </button>
                </div>
                <div
                  className="qr-photo-control-group"
                  role="group"
                  aria-label="Attachment actions"
                >
                  <label className="qr-action qr-action-secondary qr-photo-picker">
                    Replace
                    <input
                      aria-label="Replace photo"
                      type="file"
                      accept={acceptPhotos}
                      disabled={disabled}
                      className="sr-only"
                      onChange={(event) => {
                        onPick(event.target.files, selected.id);
                        event.target.value = "";
                        setTurns(0);
                        setZoom(1);
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    className="qr-action qr-action-secondary"
                    disabled={disabled}
                    onClick={() => {
                      const next = photos[index + 1] || photos[index - 1];
                      showPhoto(next?.id);
                      onRemove(selected.id);
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
              {preparing && (
                <p role="status" className="text-xs text-muted-foreground">
                  Preparing photo…
                </p>
              )}
              {error && (
                <p role="alert" className="qr-form-error">
                  {error}
                </p>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
