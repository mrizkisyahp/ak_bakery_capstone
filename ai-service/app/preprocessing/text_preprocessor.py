import json
import re
import string
from pathlib import Path

from Sastrawi.Stemmer.StemmerFactory import StemmerFactory

class TextPreprocessor:

  BRAND_ALIAS_PATTERNS = (
    (re.compile(r"\badis\s+kirani\b"), "adiskirani"),
    (re.compile(r"\bak\s+bakery\b"), "adiskirani bakery"),
    (re.compile(r"\bak\s+kitchen\b"), "adiskirani kitchen"),
  )

  def __init__(self):
    self.config_path = (
      Path(__file__).resolve().parents[2]
      / "models"
      / "intent_classifier"
      / "preprocessing_config.json"
    )
    
    self._load_config()
    
    stemmer_factory = StemmerFactory()
    self.stemmer = stemmer_factory.create_stemmer()
    
    self.punctuation_table = str.maketrans({
      char: " " for char in self.punctuation
    })
    
  def _load_config(self):
    if not self.config_path.exists():
      raise FileNotFoundError(
        f"Preprocessing config tidak ditemukan: {self.config_path}"
      )
      
    with open(self.config_path, "r", encoding="utf-8") as file:
      config = json.load(file)
    
    self.informal_words = config["informal_words"]
    self.stopwords = set(config["stopwords"])
    self.stemming_exceptions = config["stemming_exceptions"]
    self.punctuation = config["punctuation"]
    
  def preprocess(self, text: str) -> str:
    if not isinstance(text, str):
      raise TypeError("Input preprocessing harus berupa string.")

    # lowercase
    text = text.lower()
    
    # membersihkan whitespace
    text = re.sub(r"\s+", " ", text).strip()
    
    # mengganti tanda baca dengan spasi
    text = text.translate(self.punctuation_table)
    text = re.sub(r"\s+", " ", text).strip()
    
    # normalisasi variasi penulisan nama merek
    for pattern, replacement in self.BRAND_ALIAS_PATTERNS:
      text = pattern.sub(replacement, text)

    # normalisasi kata informal
    words = text.split()
    words = [
      self.informal_words.get(word, word)
      for word in words
    ]
    
    # stopword removal
    words = [
      word for word in words
      if word not in self.stopwords
    ]
    
    # stemming dengan pengecualian khusus
    stemmed_words = []
    
    for word in words:
      if word in self.stemming_exceptions:
        stemmed_word = self.stemming_exceptions[word]
      else:
        stemmed_word = self.stemmer.stem(word)
        
      stemmed_words.append(stemmed_word)
    
    return " ".join(stemmed_words)
      