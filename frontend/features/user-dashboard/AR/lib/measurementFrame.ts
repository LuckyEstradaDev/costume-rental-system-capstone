import type {NormalizedLandmark} from "@mediapipe/tasks-vision";
import {SHOULDER_VIS_MIN} from "../config";

export type FramePoint = {x: number; y: number};
export type MeasurementFrame = {
  image: string;
  width: number;
  height: number;
  shoulders: [FramePoint, FramePoint];
  hips: [FramePoint, FramePoint];
  shoulderM: number;
};
export type FrameRequest = (frame: MeasurementFrame | null) => void;

export function freezeMeasurementFrame(
  video: HTMLVideoElement,
  pose: NormalizedLandmark[],
  shoulderM: number,
): MeasurementFrame | null {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) return null;

  function point(index: number): FramePoint | null {
    const p = pose[index];
    if (!p || p.visibility < SHOULDER_VIS_MIN || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return null;
    return {x: (1 - p.x) * width, y: p.y * height};
  }

  const left = point(11);
  const right = point(12);
  const leftHip = point(23);
  const rightHip = point(24);
  if (!left || !right || !leftHip || !rightHip || !(point(15) || point(16))) return null;
  if (leftHip.y + rightHip.y <= left.y + right.y || left.x === right.x) return null;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.translate(width, 0);
  context.scale(-1, 1);
  context.drawImage(video, 0, 0, width, height);

  return {
    image: canvas.toDataURL("image/jpeg", 0.92),
    width,
    height,
    shoulders: left.x <= right.x ? [left, right] : [right, left],
    hips: [leftHip, rightHip],
    shoulderM,
  };
}
