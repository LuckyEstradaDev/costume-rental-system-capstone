export type FramePoint = {x: number; y: number};
export type MeasurementFrame = {
  image: string;
  width: number;
  height: number;
};

export function freezeMeasurementFrame(video?: HTMLVideoElement | null): MeasurementFrame | null {
  if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null;
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;

  // Mirror the frozen frame to match the selfie preview.
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(video, 0, 0, width, height);
  return {image: canvas.toDataURL("image/jpeg", 0.92), width, height};
}
