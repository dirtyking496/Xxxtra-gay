import os, io, secrets, threading, hmac
from fastapi import FastAPI, UploadFile, File, Form, HTTPException, Header
from fastapi.responses import Response
from PIL import Image, ImageOps
app=FastAPI()
lock=threading.Lock()
pipe=None
styles=["cinematic studio portrait","cyberpunk neon portrait","luxury gold fashion portrait","streetwear editorial portrait","blue holographic portrait","retro fashion portrait"]
@app.get("/api/health")
def health():
 return {"status":"ok","model_loaded":pipe is not None,"configured":bool(os.getenv("AVATAR_API_KEY"))}
@app.post("/api/avatar")
def avatar(photo:UploadFile=File(...),style:str=Form(...),authorization:str=Header(default="")):
 global pipe
 key=os.getenv("AVATAR_API_KEY","")
 if not key or not hmac.compare_digest(authorization,"Bearer "+key): raise HTTPException(401,"Unauthorized")
 if style not in styles: raise HTTPException(400,"Invalid style")
 data=photo.file.read(10*1024*1024+1)
 if len(data)>10*1024*1024: raise HTTPException(413,"Image too large")
 try:
  im=Image.open(io.BytesIO(data))
  if im.width*im.height>25000000: raise ValueError()
  im=ImageOps.fit(ImageOps.exif_transpose(im).convert("RGB"),(512,512))
 except Exception: raise HTTPException(400,"Invalid image")
 if not lock.acquire(blocking=False): raise HTTPException(429,"Busy")
 try:
  import torch
  from diffusers import StableDiffusionImg2ImgPipeline
  if pipe is None:
   device="cuda" if torch.cuda.is_available() else "cpu"
   pipe=StableDiffusionImg2ImgPipeline.from_pretrained("stable-diffusion-v1-5/stable-diffusion-v1-5",torch_dtype=torch.float16 if device=="cuda" else torch.float32).to(device)
  result=pipe(prompt="Photorealistic portrait, preserve facial features, "+style,image=im,strength=.4,guidance_scale=7,num_inference_steps=25,generator=torch.Generator(device=pipe.device).manual_seed(secrets.randbits(32)))
  if result.nsfw_content_detected is None or any(result.nsfw_content_detected): raise HTTPException(422,"Image rejected")
  out=io.BytesIO();result.images[0].save(out,format="PNG")
  return Response(out.getvalue(),media_type="image/png",headers={"Cache-Control":"no-store"})
 finally: lock.release()
