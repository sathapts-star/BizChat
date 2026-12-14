
import os
import math

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

api_key = os.getenv("GEMINI_API_KEY")

if not api_key:
    raise ValueError("GEMINI_API_KEY is missing from .env")

client = genai.Client(api_key=api_key)

EMBEDDING_MODEL = "gemini-embedding-001"
EMBEDDING_DIMENSIONS = 3072

CHUNK_SIZE = 800
CHUNK_OVERLAP = 150
BATCH_SIZE = 50


def split_text_into_chunks(text):
    """Split extracted PDF text into overlapping chunks."""

    if not text or not text.strip():
        return []

    words = text.split()
    chunks = []

    start = 0

    while start < len(words):
        end = start + CHUNK_SIZE

        chunk = " ".join(words[start:end]).strip()

        if chunk:
            chunks.append(chunk)

        if end >= len(words):
            break

        start = end - CHUNK_OVERLAP

    return chunks


def generate_embeddings(chunks):
    """Generate embeddings for document chunks in batches."""

    if not chunks:
        return []

    all_embeddings = []

    for start in range(0, len(chunks), BATCH_SIZE):

        batch = chunks[start:start + BATCH_SIZE]

        response = client.models.embed_content(
            model=EMBEDDING_MODEL,
            contents=batch,
            config=types.EmbedContentConfig(
                task_type="RETRIEVAL_DOCUMENT",
                output_dimensionality=EMBEDDING_DIMENSIONS
            )
        )

        if not response.embeddings:
            raise ValueError("Gemini returned no embeddings.")

        for embedding in response.embeddings:
            all_embeddings.append(embedding.values)

    return all_embeddings


def cosine_similarity(vector_a, vector_b):
    """Calculate cosine similarity between two vectors."""

    dot_product = sum(
        a * b for a, b in zip(vector_a, vector_b)
    )

    magnitude_a = math.sqrt(sum(a * a for a in vector_a))
    magnitude_b = math.sqrt(sum(b * b for b in vector_b))

    if magnitude_a == 0 or magnitude_b == 0:
        return 0.0

    return dot_product / (magnitude_a * magnitude_b)


def retrieve_relevant_chunks(question, chunks, embeddings, top_k=3):
    """Retrieve the most relevant document chunks for a question."""

    if not chunks or not embeddings:
        return []

    if len(chunks) != len(embeddings):
        raise ValueError("Chunk and embedding counts do not match.")

    response = client.models.embed_content(
        model=EMBEDDING_MODEL,
        contents=question,
        config=types.EmbedContentConfig(
            task_type="RETRIEVAL_QUERY",
            output_dimensionality=EMBEDDING_DIMENSIONS
        )
    )

    if not response.embeddings:
        raise ValueError("Gemini returned no query embedding.")

    query_embedding = response.embeddings[0].values

    results = []

    for chunk, embedding in zip(chunks, embeddings):
        score = cosine_similarity(query_embedding, embedding)
        results.append((score, chunk))

    results.sort(key=lambda item: item[0], reverse=True)

    return results[:top_k]
