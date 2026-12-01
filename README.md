# Digital Twins

**Digital Twins** is an interactive 3D virtual fitting room for the web. Users create a personalized 3D avatar from four photos (front, back, side and T-pose side), then try on digital garments in a 360° viewer. The app checks how each garment fits their body and recommends a size before they buy.

The goal is to take the guesswork out of online clothes shopping. Instead of relying on generic size charts, shoppers see clothes on a body that matches their real proportions and get a fit assessment for each region (chest, waist, hips and so on).

## Features

- **Avatar from 4 photos.** Guided photo capture with pose checks on the device, so bad photos are caught before upload.
- **3D body reconstruction.** A parametric SMPL-X body model is fitted to the photos and scaled to the user's real height, producing an avatar and body measurements.
- **Virtual try-on.** Rigged 3D garments are bound to the avatar's skeleton and shown in an interactive 360° viewer.
- **Fit assessment and size prediction.** Avatar measurements are compared against each garment's size chart to show where it's tight, good or loose, plus a recommended size.
- **Privacy first.** Photos are stored privately and users can delete their photos and avatar at any time.

## How it works

1. **Capture.** The user takes or uploads four photos. MediaPipe checks the pose and framing in the browser.
2. **Detect.** Pose landmarks and a body mask are extracted from each photo.
3. **Reconstruct.** A GPU job fits an SMPL-X body to all four views and exports the avatar (GLB) and its measurements.
4. **Try on.** Garments created and rigged in Blender are loaded onto the avatar using Linear Blend Skinning, with collision correction.
5. **Fit.** The app compares body measurements against garment size charts and recommends the best size.

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js, TypeScript, Tailwind CSS, React Three Fiber / Three.js |
| Backend | Python, FastAPI |
| Infrastructure | Google Cloud Run, private G2/L4 GPU VM, Firestore, Cloud Storage, Secret Manager |
| Computer vision & ML | OpenCV, MediaPipe (pose detection, background segmentation), SMPL-X, PyTorch |
| 3D garment pipeline | Blender, GLB/glTF, Linear Blend Skinning, collision correction |

## Docker deployment

The repository includes a root-level `Dockerfile` for building the Next.js app as a production container. Next.js standalone output keeps the runtime image smaller. Build from the repository root so Docker can find the `Dockerfile` and `package-lock.json`:

```sh
docker build -t digital-twins-web .
```

Run the container locally on port 8080. Set a unique `AUTH_SECRET`; do not commit secrets to the repository.

```sh
docker run --rm -p 8080:8080 \
	-e PORT=8080 \
	-e AUTH_SECRET="$(openssl rand -base64 32)" \
	digital-twins-web
```

For Google Cloud Build, use the repository root (`.`) as the build context and the root-level `Dockerfile`. When deploying to Cloud Run, provide `AUTH_SECRET` as a runtime environment variable or Secret Manager secret. Cloud Run sets `PORT` for the container automatically.

## GPU avatar worker

The dev Terraform environment provisions a private `g2-standard-4` VM in `us-east4-a` for avatar inference. It has no public IP; the app reaches port 8000 over the VPC, and administrators connect through IAP. The VM uses a persistent disk for licensed CameraHMR and SMPL-X files and reads its API token from Secret Manager.

The main-branch `Avatar worker (dev)` workflow builds and pushes `ml1/Dockerfile` to Artifact Registry when `ml1/` changes. Run that workflow successfully before applying the infrastructure for the first time, since the VM pulls the `latest` image on startup. A running VM does not automatically adopt new image versions; restart it after a worker image update. Copy licensed model files to `/var/lib/avatar-models` on the VM before using inference.

The G2 VM and persistent disk can incur significant ongoing charges. Terraform configuration does not create resources until an authorized operator runs `terraform apply`; review the plan and current GPU pricing first. Real CameraHMR inference and the cloud startup sequence still require validation after provisioning.
