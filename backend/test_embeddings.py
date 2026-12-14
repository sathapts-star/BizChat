
from dotenv import load_dotenv

load_dotenv()

from rag import (
    split_text_into_chunks,
    generate_embeddings,
    retrieve_relevant_chunks
)

business_text = """
GreenBasket sales increased by 20% during this quarter.
Customer satisfaction improved by 15%.
Vegetable sales increased by 10%.
The company introduced five new organic products.
"""
chunks = split_text_into_chunks(business_text)

embeddings = generate_embeddings(chunks)

question = "What was the sales growth?"

results = retrieve_relevant_chunks(
    question,
    chunks,
    embeddings
)

print("\nUser Question:", question)
print("\nRelevant Information:")

for score, chunk in results:
    print("\nSimilarity Score:", round(score, 4))
    print("Text:", chunk)
