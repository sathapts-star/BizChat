----BizChat – Chat with Your Business Data

An AI-powered Business Intelligence application that allows users to upload business reports in PDF format, ask questions in natural language, analyze business performance, compare data, and generate business reports.

 ----Project Overview

Businesses store valuable information in reports, but extracting meaningful insights manually can be time-consuming.

BizChat simplifies this process by allowing users to interact with their business documents through an AI-powered chat interface.

Instead of manually searching through reports, users can ask questions and receive relevant answers based on their uploaded business data.

----Key Features

- **Document Management:** Upload, view, and manage business PDF documents.
- **AI-Powered Chat:** Ask questions about uploaded business reports using natural language.
- **Retrieval-Augmented Generation (RAG):** Retrieve relevant document content to generate context-based answers.
- **Business Analytics:** View important business metrics and monthly performance.
- **Data Comparison:** Compare business information across selected documents.
- **PDF Report Generation:** Generate downloadable business performance reports.
- **Chat History:** Access previous conversations.
- **Dashboard:** View business information through a centralized interface.

----Technologies Used

----Frontend
- React.js
- JavaScript
- HTML5
- CSS3
- Vite

----Backend
- Python
- FastAPI
- Google Gemini API
- Retrieval-Augmented Generation (RAG)

----Data Processing and Reporting
- PDF processing using PyPDF
- Report generation using ReportLab
- Gemini Embeddings

----Project Structure

```text
BizChat/
│
├── backend/
│   ├── main.py
│   ├── rag.py
│   ├── Document/
│   └── requirements.txt
│
├── frontend/
│   ├── src/
│   │   ├── App.jsx
│   │   ├── App.css
│   │   ├── index.css
│   │   └── main.jsx
│   ├── package.json
│   └── vite.config.js
│
└── .gitignore
```

----Installation and Setup

---- 1. Clone the Repository

```bash
git clone https://github.com/sathapts-star/BizChat.git
cd BizChat
```

### 2. Backend Setup

```bash
cd backend
python -m venv venv
```

Activate the virtual environment on Windows:

```bash
venv\Scripts\activate
```

Install the backend dependencies:

```bash
pip install -r requirements.txt
```

Create a `.env` file inside the backend folder:

```env
GEMINI_API_KEY=your_gemini_api_key
```

Start the backend:

```bash
python -m uvicorn main:app --reload
```

Backend URL: `http://127.0.0.1:8000`

API Documentation: `http://127.0.0.1:8000/docs`

### 3. Frontend Setup

Open another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open the frontend URL displayed in your terminal.

## Application Workflow

1. Upload business PDF reports.
2. Extract and process document content.
3. Generate embeddings for document retrieval.
4. Ask business-related questions through AI Chat.
5. Retrieve relevant information using RAG.
6. Analyze business performance.
7. Compare documents and generate PDF reports.

## Project Objective

The primary objective of BizChat is to simplify business data analysis by combining Full Stack Development, Artificial Intelligence, and Business Analytics.

It helps users convert unstructured business reports into meaningful insights through a conversational interface.

## Future Enhancements

- Business forecasting.
- Advanced visualization.
- CRM integration.
- Improved multi-document analysis.

## Developer

**Sathananthavathi Satha**

MBA – Business Analytics  
B.Sc. Computer Science

GitHub: https://github.com/sathapts-star

---

*BizChat – Making Business Data Easier to Understand.*
