# Vercel API deployment

This directory is the lightweight HTTP bridge. It does not install PyTorch,
Diffusers, Transformers, or model weights. Image generation runs in the separate
Hugging Face ZeroGPU Space in the `zerogpu/` directory.

## Vercel project settings

- Framework preset: Other (or FastAPI, if detected by Vercel)
- Root Directory: `avatar-server`
- Install Command: leave the default
- Build Command: leave empty/default for the Python function

Add these environment variables in the Vercel project:

- `AVATAR_API_KEY`: a long random secret. The calling application sends it as
  `Authorization: Bearer <secret>`.
- `HF_SPACE_ID`: the Hugging Face Space identifier, for example
  `your-huggingface-user/your-space-name`.
- `HF_TOKEN`: optional for a public Space; required if the Space is private or
  gated. Use a Hugging Face token with only the access it needs.

Redeploy after setting the variables.

## Hugging Face setup

1. Create an eligible Gradio Space and select ZeroGPU if available to the account.
2. Copy the contents of the repository's `zerogpu/` directory into that Space.
3. Wait for the Space to finish building and test its Gradio interface.
4. Set `HF_SPACE_ID` in Vercel to that Space's exact owner/name.

ZeroGPU availability and free compute are quota-limited and subject to Hugging
Face eligibility. Do not assume unlimited free inference.

## API

- `GET /api/health`: reports whether the bridge has its required configuration.
- `POST /api/avatar`: multipart fields `photo`, `style`, and `consent=true`.
  Also requires `Authorization: Bearer <AVATAR_API_KEY>`.

Supported styles:
- `cinematic studio portrait`
- `cyberpunk neon portrait`
- `luxury gold fashion portrait`
- `streetwear editorial portrait`
- `blue holographic portrait`
- `retro fashion portrait`

The calling app must show a clear consent statement and send `consent=true`
only after the user agrees. Generated images are returned as PNG with
`Cache-Control: no-store`.

## Validation

After deployment, call `GET /api/health`. It should return `status: ok`,
`space_configured: true`, and `api_key_configured: true`. Then test an avatar
request with a real Hugging Face Space and a valid API key. A healthy endpoint
alone does not prove GPU inference works.
