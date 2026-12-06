---
title: XXXTRA Avatar AI
sdk: gradio
sdk_version: 5.49.1
app_file: app.py
python_version: "3.12"
---

# XXXTRA Avatar AI — ZeroGPU

This Space hosts the Stable Diffusion image-to-image model. Copy the files in this
directory into a separate Hugging Face Gradio Space, then select ZeroGPU if the
account and Space are eligible.

The Space exposes the Gradio API endpoint `/predict` with three inputs:
1. Profile photo
2. One of the six supported avatar styles
3. Explicit photo-processing consent

The Vercel API calls this endpoint through `gradio_client`. Keep the Space public
or configure a Hugging Face access token on the Vercel project.

ZeroGPU free usage is quota-limited and subject to Hugging Face eligibility and
availability. This setup does not guarantee unlimited free GPU inference.
