import joblib
from pathlib import Path

from app.preprocessing.text_preprocessor import TextPreprocessor

class IntentClassifier:
  
  def __init__(self):
    self.model_dir = (
      Path(__file__).resolve().parents[2] / "models/intent_classifier/"
    )
    
    self.model_path = self.model_dir / "intent_classifier.joblib"
    self.vectorizer_path = self.model_dir / "tfidf_vectorizer.joblib"
    
    # validasi file model
    if not self.model_path.exists():
      raise FileNotFoundError(
        f"Model tidak ditemukan: {self.model_path}"
      )
      
    if not self.vectorizer_path.exists():
      raise FileNotFoundError(
        f"TF-IDF vectorizer tidak ditemukan: {self.vectorizer_path}"
      )
      
    # load model dan vectorizer
    self.model = joblib.load(self.model_path)
    self.vectorizer = joblib.load(self.vectorizer_path)
    
    # inisialisasi preprocessing
    self.preprocessor = TextPreprocessor()
    
  def predict(self, text: str) -> dict:
    if not isinstance(text, str):
      raise TypeError("Input harus berupa string.")

    if not text.strip():
      raise ValueError("Input tidak boleh kosong.")
    
    # preprocessing teks
    processed_text = self.preprocessor.preprocess(text)
    
    # tf-idf transformation
    text_vector = self.vectorizer.transform([processed_text])
    
    # prediksi intent
    predicted_intent = self.model.predict(text_vector)[0]
    
    # mengambil confidence dari probabilitas model
    probabilities = self.model.predict_proba(text_vector)[0]
    
    predicted_index = list(self.model.classes_).index(
      predicted_intent
    )
    
    confidence = float(probabilities[predicted_index])
    
    return {
      "intent": predicted_intent,
      "confidence": confidence
    }
    
    