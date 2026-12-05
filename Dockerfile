FROM python:3.11-slim
WORKDIR /app
COPY avatar-server/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY avatar-server /app/avatar-server
ENV PORT=8000
CMD ["sh","-c","uvicorn app:app --app-dir /app/avatar-server --host 0.0.0.0 --port ${PORT:-8000}"]
