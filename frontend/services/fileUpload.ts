import {isAxiosError} from "axios";
import {api} from "@/lib/axios";

const progress = new WeakMap<File, number>();
const listeners = new Set<() => void>();

export const getProgress = (file: File) => progress.get(file);
export function subscribeProgress(callback: () => void) {
  listeners.add(callback);
  return () => {listeners.delete(callback)};
}

export class UploadError extends Error {}

export async function uploadFile<T>(path: string, field: string, file: File) {
  const data = new FormData();
  data.append(field, file);
  const update = (percent: number) => {
    progress.set(file, percent);
    listeners.forEach((listener) => listener());
  };
  update(0);
  try {
    const response = await api.post<T>(path, data, {
      onUploadProgress: ({progress}) => {
        if (progress != null) update(Math.min(99, Math.floor(progress * 100)));
      },
    });
    update(100);
    return response;
  } catch (error) {
    update(-1);
    const response = isAxiosError<{message?: string}>(error) ? error.response : undefined;
    const message = response?.status === 413 ? "The server rejected the file size. Choose a smaller file."
      : response?.status === 400 ? response.data?.message
      : !response ? "Check your connection and try again." : undefined;
    throw new UploadError(`Could not upload ${file.name}. ${message || "Try again or choose another file."}`);
  }
}
