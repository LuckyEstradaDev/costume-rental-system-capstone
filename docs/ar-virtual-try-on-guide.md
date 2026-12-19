# AR Virtual Try-On — Developer Guide

> Follow the [numbered AR implementation guide](../ar-try-on-implementation/1-prepare-garment-and-inventory.md) for the storefront code and its implementation sequence.

Morena's AR feature uses the customer's camera to place a 3D gown or barong over their live image. It also estimates how a selected size may fit. The moving preview and the fit result are two parts of the same feature. The preview follows the user's current pose. The result compares one accepted body measurement snapshot with the shop's measurements for the selected size.

## 1. Try it as a customer

1. Run the frontend and backend using the project setup. Open the site on localhost or HTTPS so the browser can ask for camera access.
2. Open an outfit with a working 3D model and at least one size with a positive shoulder or waist measurement. Choose the color variant you want to try.
3. Open **Try in AR** and allow camera access. Make sure both shoulders, both hips, and your free wrist are visible in good light.
4. Select **Measure body**. Enter your tape-measured waist circumference in inches if you want a waist result. Hold a standard 85.6 mm-wide card flat against your upper chest and angle your free arm down and away from your body during the five-second countdown.
5. On the frozen frame, match the card outline, then mark your shoulders, torso, and cuff. On mobile, tap **Instructions** for help. Dragging or resizing the card outline opens a magnified view of its corner at the top left. Review the measurements and choose **Start try-on**.
6. Move your arms and turn slightly to see the overlay follow you. Change the size to update the fit result, or retake the measurement if your first capture was poor.

## 2. How an outfit gets AR support

| Step | What the system does |
| --- | --- |
| Staff prepares an outfit | In the inventory editor, staff adds a 3D model and enters the actual garment measurements for each variant and size in inches. Add shoulder and waist, plus sleeve length and outfit length where applicable. |
| Backend stores the model URL | The editor sends the GLB file as the multipart field named `model` to `POST /api/cloudinary/upload-model`. The backend uploads the file to Cloudinary as a raw asset, returns its URL, and the outfit is saved with that URL in `modelURL`. |
| Product page checks eligibility | `getOutfitArFit()` reads the model URL and the selected variant. It includes sizes with a positive shoulder or waist measurement. With no selected variant, it scans the outfit's variants. The page only opens AR when it has a model URL and eligible sizes. |
| Product page opens AR | The page passes `modelUrl`, `sizes`, `sizeMeasurements`, `category`, and the signed-in account ID when available. |

Start with an existing Barong GLB under [artifacts/AR](../artifacts/AR/) when checking a new Blender export. Export a `.glb` at its real garment size, using one Blender unit per metre. Export the armature with the mesh for moving sleeves. The loader recognizes names such as `arm.l`, `forearm.l`, and their right-side equivalents after normalizing punctuation and case. A model without a compatible rig can load as a static overlay. A size change compares measurements against the selected size while the preview continues to use the uploaded model.

## 3. What happens while AR is running

1. **Set up the preview.** The product page mounts `ARRoot`. Below `64rem`, try-on and measurement capture use edge-to-edge viewport dialogs. At `64rem` and above, try-on uses the large inset dialog and measurement capture uses the centered dialog. The model loader fetches the GLB and prepares the mesh and its bones. [Storefront entry point and dialog code](../ar-try-on-implementation/2-open-try-on-and-start-camera.md)
2. **Find body points.** MediaPipe Pose Landmarker looks for *landmarks*, meaning body points such as shoulders, elbows, wrists, and hips. It uses the model at `frontend/public/models/pose_landmarker_full.task` and loads matching WebAssembly files from a CDN. Pose detection tries GPU first, with CPU as a fallback.
3. **Place the garment.** The tracker maps the mirrored camera image to the Three.js scene. It accounts for empty space around the video when the whole camera image is fitted inside the preview. It uses the shoulders to place the garment, the torso to estimate turning and tilt, and the arms to guide compatible sleeve bones.
4. **Keep movement smooth.** The tracker updates a shared object called the *runtime* with the garment's desired position and rotation. Pose detection runs up to about 30 times per second. Three.js runs a separate drawing loop that gradually moves the garment toward those targets. React state is used for controls and messages.
5. **Measure and compare.** The pose loop supplies a single frozen frame. The marked card width converts the shoulder, torso, and cuff distances from pixels to metres and sets the scale for the live preview. After the customer accepts the measurements, the fit calculator uses them to evaluate the selected size. [Frozen-frame measurement code](../ar-try-on-implementation/5-capture-body-measurements.md)
6. **Close the session.** The AR screen unmounts. The webcam component releases the camera, the pose hook cancels detection and closes MediaPipe, and the renderer disposes of its WebGL renderer.

### How to read the fit result

- A comparison can show a fit, a warning, or unavailable data. The general measurement tolerance is 2 inches. Waist has its own fit rules in `bodyFit.ts`.
- Long-cut categories such as gowns, dresses, and Filipiniana show shoulder and waist results. Other categories can also show sleeve fit. The marked torso length is available in the measurement review.
- The optional waist value comes from the customer's tape measurement. An empty waist field leaves waist fit unknown. The camera estimate depends on visibility, calibration, and pose. Use a tape measurement when accurate sizing matters.
- The accepted capture and preview calibration stay in memory for the current camera session. Camera frames and live fit calculations stay in the browser. Choose **View measurements** and **Measure again** to replace the capture.

## 4. Where to make changes

Most AR code is under [frontend/features/user-dashboard/AR](../frontend/features/user-dashboard/AR/).

| If you want to change… | Start here |
| --- | --- |
| Which outfits or variants can open AR | [outfitAr.ts](../frontend/features/user-dashboard/browse-tab/utils/outfitAr.ts) |
| Preview layout, capture controls, and size selection | `ARRoot.tsx`, `components/WebCam.tsx`, `components/MeasurementCapture.tsx`, `components/Hud.tsx` |
| How the webcam pose updates the garment | `hooks/useARTracking.ts`, `hooks/usePoseTracking.ts`, `lib/overlayTargets.ts`, `lib/objectFit.ts` |
| How the model loads and its sleeves move | `hooks/useGarmentModel.ts`, `lib/modelRig.ts`, `lib/poseMath.ts`, `hooks/useRenderer.ts` |
| Frozen-frame calibration, marking instructions, and card magnifier | `components/MeasurementCapture.tsx`, `components/CardMagnifier.tsx`, `lib/measurementFrame.ts`, `lib/calibration.ts` |
| Size selection and fit rules | `lib/bodyFit.ts` |
| Tracking speed, visibility thresholds, and alignment debugging | `config.ts`. Set `SHOW_ALIGNMENT_DEBUG` for a local alignment check. |
| How models are uploaded | [modelUploadService.ts](../frontend/services/modelUploadService.ts), [ImageRoutes.ts](../backend/src/routes/ImageRoutes.ts), [ImageController.ts](../backend/src/controllers/ImageController.ts) |

Read `index.tsx` and `ARRoot.tsx` first. Follow `useARTracking.ts` into the three tracking, model, and renderer hooks. Open `runtime.ts` and `types.ts` if you need to see what the hooks share.

## 5. Quick troubleshooting

| Symptom | First thing to check |
| --- | --- |
| Try-on button is missing | Confirm the outfit has a model URL and the selected color has at least one size with a shoulder or waist measurement above zero. |
| Camera never starts | Check browser permission and use localhost or HTTPS. Close any app that's using the camera. |
| Camera works but pose never starts | In the Network panel, check the pose model and CDN WebAssembly requests. Look for `[pose]` messages in the console. |
| Garment is invisible or sleeves stay still | Check that the GLB opens and the URL loads in the browser. Inspect the armature and bone names. |
| Garment slides away from the image after resizing | Check mirrored coordinates, video letterboxing, and the canvas sizing before adjusting garment offsets. |
| Fit says no data or seems inaccurate | Check that garment measurements use inches. Retake calibration and capture in good light. Enter a tape measurement for waist results. |

Before handing over an AR change, try a gown and a barong. Check camera denial, card marking, capture and retake, a size change, rotation and arm motion, and closing the preview. On mobile, also check the viewport layout, collapsible instructions, and fixed card magnifier. [Repository tests and manual checks](../ar-try-on-implementation/7-verify-and-troubleshoot.md)
