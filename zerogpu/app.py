import secrets

import gradio as gr
import spaces
import torch
from diffusers import StableDiffusionImg2ImgPipeline
from PIL import ImageOps

MODEL_ID = "stable-diffusion-v1-5/stable-diffusion-v1-5"

STYLES = [
    "cinematic studio portrait",
    "cyberpunk neon portrait",
    "luxury gold fashion portrait",
    "streetwear editorial portrait",
    "blue holographic portrait",
    "retro fashion portrait",
]

pipe = StableDiffusionImg2ImgPipeline.from_pretrained(
    MODEL_ID,
    torch_dtype=torch.float16,
).to("cuda")


@spaces.GPU(duration=60)
def generate(photo, style, consent):
    if not consent:
        raise gr.Error("Consent is required before processing the photo.")
    if photo is None:
        raise gr.Error("Upload a profile photo first.")
    if style not in STYLES:
        raise gr.Error("Select one of the available avatar styles.")

    image = ImageOps.fit(photo.convert("RGB"), (512, 512))
    result = pipe(
        prompt="Photorealistic portrait, preserve the person's facial features, " + style,
        image=image,
        strength=0.4,
        guidance_scale=7,
        num_inference_steps=20,
        generator=torch.Generator(device="cuda").manual_seed(secrets.randbits(32)),
    )

    if result.nsfw_content_detected is None or any(result.nsfw_content_detected):
        raise gr.Error("Image rejected by the safety filter.")

    return result.images[0]


demo = gr.Interface(
    fn=generate,
    inputs=[
        gr.Image(type="pil", label="Profile photo"),
        gr.Dropdown(choices=STYLES, value=STYLES[0], label="Avatar style"),
        gr.Checkbox(label="I confirm that I have permission to process this photo"),
    ],
    outputs=gr.Image(type="pil", label="Generated avatar"),
    title="XXXTRA Avatar AI",
    description="AI avatar generation powered by ZeroGPU. Processing requires explicit photo consent.",
    api_name="predict",
).queue(default_concurrency_limit=1)

demo.launch()
