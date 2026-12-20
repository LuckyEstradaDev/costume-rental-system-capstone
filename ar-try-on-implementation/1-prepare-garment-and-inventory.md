# 1. Start and stop the camera

```mermaid
flowchart TD
  A[Camera] --> B[Pose tracking] --> C[Garment rendering] --> D[Frozen frame] --> E[Measurement math] --> F[Mark and review] --> G[Integration]
```

Copy each file to the path above its code block in your existing project. Complete all seven steps before mounting the component.

1. Start and stop the camera
2. [Track body landmarks](2-open-try-on-and-start-camera.md)
3. [Render the garment](3-track-pose-and-project-landmarks.md)
4. [Freeze a measurement frame](4-load-and-render-garment.md)
5. [Calculate body measurements](5-capture-body-measurements.md)
6. [Mark and review the frozen frame](6-evaluate-fit-and-show-feedback.md)
7. [Connect the feature to your screen](7-verify-and-troubleshoot.md)

Install the AR packages in your existing React project. Place the [pose model](../frontend/public/models/pose_landmarker_full.task) at public/models/pose_landmarker_full.task and your [garment GLB](../artifacts/AR/BARONG-rigged.glb) at public/models/barong.glb. Serve the files in node_modules/@mediapipe/tasks-vision/wasm under public/mediapipe/wasm. Open the camera on localhost or HTTPS.

```sh
npm install @mediapipe/tasks-vision@0.10.35 three@0.185.1 react-webcam
```

### components/WebCam.jsx — Starts the camera and exposes the video element

**Code** - `features/try-on/components/WebCam.jsx`

```jsx
import { forwardRef, useImperativeHandle, useRef } from "react";
import Webcam from "react-webcam";
const WebCam = forwardRef((props, ref) => {
    const { onStatusChange, onCameraReady } = props;
    const webcamRef = useRef(null);
    useImperativeHandle(ref, () => ({
        get video() {
            return webcamRef.current?.video;
        },
    }));
    return (<Webcam mirrored={true} ref={webcamRef} audio={false} screenshotFormat="image/jpeg" videoConstraints={{
            facingMode: "user",
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
        }} onUserMedia={(stream) => {
            onCameraReady?.(stream.getVideoTracks()[0]?.getSettings().deviceId);
            onStatusChange?.("Camera ready");
        }} onUserMediaError={() => onStatusChange?.("Camera access denied")} style={{ display: "block", width: "100%", objectFit: "contain" }}/>);
});
WebCam.displayName = "WebCam";
export default WebCam;
```

[Next](2-open-try-on-and-start-camera.md)
