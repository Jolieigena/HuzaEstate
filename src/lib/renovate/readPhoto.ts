import { newId } from "./factory";
import type { UploadedFile } from "./types";

const MAX_SIDE_PX = 900;

/** A photo made small enough to keep with the project (a JPEG of at most 900 px on its longer side), as a data address, so it is
 *  still there when the page is reopened and the AI can redesign from it. Returns null for a file the browser cannot read as a picture. */
export function readPhoto(file: File, category: UploadedFile["category"] = "room_photo"): Promise<UploadedFile | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      const scale = Math.min(1, MAX_SIDE_PX / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const previewUrl = canvas.toDataURL("image/jpeg", 0.78);
      resolve({ id: newId("file"), name: file.name, fileType: "jpg", size: Math.round(previewUrl.length * 0.75), category, previewUrl, status: "uploaded", uploadedAt: new Date().toISOString(), uploadedBy: "You" });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** True when the project holds at least one photo the AI can redesign from. */
export const hasRedesignPhoto = (photos: UploadedFile[]) => photos.some((p) => p.previewUrl?.startsWith("data:image/"));
