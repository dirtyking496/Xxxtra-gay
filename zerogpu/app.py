import gradio as gr
import spaces
import torch
import secrets
from PIL import ImageOps
from diffusers import StableDiffusionImg2ImgPipeline

pipe = StableDiffusionImg2ImgPipeline.from_pretrained("stable-diffusion-v1-5/stable-diffusion-v1-5", torch_dtype=torch.float16).to("cuda")
styles = ["cinematic studio", "cyberpunk neon", "luxury gold", "streetwear", "blue holographic", "retro fashion"]
@spaces.GPU(duration=60)
def generate(photo, consent):
    if not consent or photo is None:
        raise gr.Error("Consent and profile photo required")
    image = ImageOps.fit(photo.convert("RGB"), (512,512))
    result = pipe(prompt="Photorealistic portrait preserving facial features, "+secrets.choice(styles), image=image, strength=0.4, num_inference_steps=20, generator=torch.Generator(device="cuda").manual_seed(secrets.randbits(32)))
    if result.nsfw_content_detected is None or any(result.nsfw_content_detected):
        raise gr.Error("Image rejected")
    return result.images[0]
gr.Interface(fn=generate, inputs=[gr.Image(type="pil"),gr.Checkbox(label="I consent to processing my own profile photo")], outputs=gr.Image(), title="XXXTRA Avatar AI").queue(default_concurrency_limit=1).launch()
