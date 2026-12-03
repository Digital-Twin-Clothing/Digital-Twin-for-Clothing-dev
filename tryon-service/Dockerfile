FROM python:3.11-slim

WORKDIR /app

COPY tryon-service/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY ml1 ./ml1
COPY tryon-service ./tryon-service

WORKDIR /app/tryon-service
ENV PORT=8080
EXPOSE 8080

CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT}"]
