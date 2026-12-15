FROM python:3.11-slim

# User non-root UID 1000 sesuai standar Hugging Face Spaces
RUN useradd -m -u 1000 user

WORKDIR /app

# Install dependencies terlebih dahulu agar cache Docker optimal
COPY --chown=user requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

# Salin hanya kode aplikasi dan artefak model
COPY --chown=user app ./app
COPY --chown=user models ./models

USER user

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PORT=7860

EXPOSE 7860

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]