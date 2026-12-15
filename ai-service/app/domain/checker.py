import json
import logging
import re

from app.core.exceptions import InvalidExternalResponseError
from app.domain.schemas import DomainCheckResult
from app.integrations.gonka.llm_client import GonkaLLMClient

logger = logging.getLogger(__name__)

class DomainChecker:
  
  def __init__(
    self,
    llm_client: GonkaLLMClient | None = None
  ):
    self.llm_client = (
      llm_client
      if llm_client is not None
      else GonkaLLMClient()
    )
  
  def check(self, message: str) -> DomainCheckResult:
    if not message or not message.strip():
      raise ValueError("Message cannot be empty")
    
    response = self.llm_client.create_chat_completion(
      messages=[
        {
          "role": "system",
          "content": self._build_system_prompt()
        },
        {
          "role": "user",
          "content": message.strip()
        }
      ],
      max_tokens=1024
    )
    
    choice = response.choices[0]
    content = choice.message.content
    finish_reason = getattr(choice, "finish_reason", None)
    
    if not content or not content.strip():
      logger.warning(
        "DomainChecker received empty LLM response (finish_reason=%s).",
        finish_reason
      )
      raise InvalidExternalResponseError(
        "LLM returned an empty response"
      )
    
    cleaned_content = self._extract_json_text(content)
      
    try:
      result = json.loads(cleaned_content)
      return DomainCheckResult.model_validate(result)
    
    except (json.JSONDecodeError, ValueError) as error:
      logger.warning(
        "DomainChecker received invalid JSON (finish_reason=%s, content=%r).",
        finish_reason,
        content
      )
      raise InvalidExternalResponseError(
        "LLM returned an invalid domain check response"
      ) from error
    
  @staticmethod
  def _extract_json_text(raw_content: str) -> str:
    text = raw_content.strip()
    
    fenced_match = re.match(
      r"^```(?:json)?\s*(.*?)\s*```$",
      text,
      flags=re.DOTALL | re.IGNORECASE
    )
    
    if fenced_match:
      return fenced_match.group(1).strip()

    return text
  
  @staticmethod
  def _build_system_prompt() -> str:
    return (
      "Kamu bertugas menentukan apakah pertanyaan pengguna "
      "masih berkaitan dengan bisnis Adiskirani Bakery.\n\n"

      "Catatan nama merek:\n"
      "- 'Adiskirani Bakery', 'Adiskirani', 'Adis Kirani Bakery', "
      "'Adis Kirani', 'AK Bakery', 'AK Kitchen', 'AK', dan asisten "
      "virtual 'AKIRA' semuanya merujuk pada bisnis yang sama "
      "(Adiskirani Bakery).\n"
      "- Jangan pernah menolak pertanyaan hanya karena perbedaan "
      "spasi, huruf besar/kecil, atau singkatan nama merek tersebut.\n\n"

      "Cakupan domain Adiskirani Bakery meliputi:\n"
      "- Produk bakery dan snack box.\n"
      "- Informasi produk dan layanan.\n"
      "- Pemesanan dan transaksi.\n"
      "- Keluhan dan pengalaman pelanggan.\n"
      "- Event atau bazaar yang diikuti Adiskirani.\n"
      "- Central kitchen dan lokasi bisnis.\n"
      "- Saluran penjualan dan komunikasi pelanggan.\n"
      "- Informasi operasional bisnis Adiskirani.\n\n"

      "Aturan klasifikasi:\n"
      "1. is_in_domain bernilai true jika pertanyaan "
      "berkaitan dengan bisnis Adiskirani Bakery "
      "(termasuk seluruh alias merek di atas).\n"
      "2. is_in_domain bernilai false jika pertanyaan "
      "tidak berkaitan dengan bisnis Adiskirani Bakery.\n"
      "3. Pertanyaan tentang informasi Adiskirani yang "
      "belum tentu tersedia di FAQ tetap termasuk domain.\n"
      "4. Jangan menganggap semua pertanyaan umum tentang roti "
      "atau makanan (tanpa kaitan dengan layanan/produk Adiskirani) "
      "otomatis berkaitan dengan Adiskirani.\n"
      "5. Jangan menjawab pertanyaan pengguna. "
      "Tugasmu hanya mengklasifikasikan domain.\n\n"

      "Berikan output JSON saja dengan format berikut:\n"
      "{\n"
      '  "is_in_domain": true,\n'
      '  "confidence": 0.95\n'
      "}\n\n"

      "Confidence harus berupa angka antara 0.0 dan 1.0."
    )
