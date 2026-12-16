import os
import json
import uuid
import re
import time
from pathlib import Path
from io import BytesIO
from datetime import datetime
from xml.sax.saxutils import escape

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from google import genai
from google.genai import errors as genai_errors
from pypdf import PdfReader
from fastapi.responses import StreamingResponse

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, HRFlowable, Table, TableStyle,
    PageBreak, KeepTogether, Image
)
from reportlab.graphics.shapes import Drawing
from reportlab.graphics.charts.barcharts import VerticalBarChart
from reportlab.graphics.charts.piecharts import Pie
from reportlab.graphics.charts.linecharts import HorizontalLineChart

load_dotenv()

from rag import (
    split_text_into_chunks,
    generate_embeddings,
    retrieve_relevant_chunks
)

BASE_DIR = Path(__file__).resolve().parent
DOCUMENT_DIR = BASE_DIR / "Document"
UPLOAD_DIR = DOCUMENT_DIR / "uploads"
PDF_PATH = DOCUMENT_DIR / "BizChat_Sample_Business_Report.pdf"
METADATA_PATH = DOCUMENT_DIR / "documents.json"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

REGULAR_FONT_PATH = BASE_DIR / "NotoSans-Regular.ttf"
BOLD_FONT_PATH = BASE_DIR / "NotoSans-Bold.ttf"
if not REGULAR_FONT_PATH.exists() or not BOLD_FONT_PATH.exists():
    raise FileNotFoundError(
        "Noto Sans font files are missing. Place NotoSans-Regular.ttf and "
        "NotoSans-Bold.ttf in the backend folder."
    )

if "BizChatNoto" not in pdfmetrics.getRegisteredFontNames():
    pdfmetrics.registerFont(TTFont("BizChatNoto", str(REGULAR_FONT_PATH)))
if "BizChatNoto-Bold" not in pdfmetrics.getRegisteredFontNames():
    pdfmetrics.registerFont(TTFont("BizChatNoto-Bold", str(BOLD_FONT_PATH)))
pdfmetrics.registerFontFamily(
    "BizChatNoto", normal="BizChatNoto", bold="BizChatNoto-Bold",
    italic="BizChatNoto", boldItalic="BizChatNoto-Bold"
)

api_key = os.getenv("GEMINI_API_KEY")
client = genai.Client(api_key=api_key) if api_key else None
MODEL_NAME = "gemini-3.5-flash-lite"

PURPLE = colors.HexColor("#5B3CC4")
PURPLE_DARK = colors.HexColor("#392477")
PURPLE_LIGHT = colors.HexColor("#F1EDFC")
LAVENDER = colors.HexColor("#DCD3F6")
INK = colors.HexColor("#25213A")
MUTED = colors.HexColor("#706B80")
PALE = colors.HexColor("#F7F6FA")
BORDER = colors.HexColor("#E7E3EF")
WHITE = colors.white

app = FastAPI(title="BizChat API")
app.add_middleware(
    CORSMiddleware,
    app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:5174",
        "https://biz-chat-m6tca9991-ptsatha0911-7877.vercel.app"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"]
),
    allow_credentials=True, allow_methods=["*"], allow_headers=["*"]
)

documents = {}
default_chunks = []
default_embeddings = []


class ChatRequest(BaseModel):
    question: str
    selected_document_ids: list[str] | None = None


class AnalyticsRequest(BaseModel):
    selected_document_ids: list[str] | None = None


class CompareRequest(BaseModel):
    selected_document_ids: list[str]


class ReportRequest(BaseModel):
    selected_document_ids: list[str]


def generate_ai_content(prompt, attempts=3):
    """Retry temporary Gemini overloads; surface a clear error after final attempt."""
    if client is None:
        raise HTTPException(status_code=500, detail="Gemini API key is missing. Check backend/.env")
    last_error = None
    for attempt in range(attempts):
        try:
            return client.models.generate_content(model=MODEL_NAME, contents=prompt)
        except Exception as exc:
            last_error = exc
            message = str(exc).lower()
            temporary = any(term in message for term in (
                "503", "unavailable", "high demand", "429", "resource_exhausted",
                "500", "internal"
            ))
            if not temporary or attempt == attempts - 1:
                raise
            time.sleep(2 ** attempt)
    raise last_error


def format_report_text(value):
    safe_text = escape(str(value))
    safe_text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", safe_text)
    safe_text = re.sub(r"`([^`]+)`", r"<font name='BizChatNoto-Bold'>\1</font>", safe_text)
    return safe_text


def save_metadata():
    metadata = []
    for document in documents.values():
        metadata.append({
            "id": document["id"], "filename": document["filename"],
            "pages": document["pages"], "total_chunks": document["total_chunks"],
            "created_at": document["created_at"], "size": document["size"]
        })
    temp_path = METADATA_PATH.with_suffix(".tmp")
    temp_path.write_text(json.dumps(metadata, indent=4), encoding="utf-8")
    temp_path.replace(METADATA_PATH)


def load_metadata():
    if not METADATA_PATH.exists():
        return
    try:
        metadata = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
        for item in metadata:
            file_path = UPLOAD_DIR / f"{item['id']}.pdf"
            if file_path.exists():
                documents[item["id"]] = {
                    **item, "path": file_path, "chunks": [], "embeddings": []
                }
    except Exception as exc:
        print("Metadata Loading Error:", repr(exc))


load_metadata()


def extract_pdf_text(contents):
    reader = PdfReader(BytesIO(contents))
    text = "\n".join(page.extract_text() or "" for page in reader.pages)
    if not text.strip():
        raise ValueError("No readable text found in this PDF.")
    return reader, text


def create_document_index(text):
    chunks = split_text_into_chunks(text)
    if not chunks:
        raise ValueError("No readable text chunks found.")
    embeddings = generate_embeddings(chunks)
    if len(embeddings) != len(chunks):
        raise ValueError("Embedding count does not match chunk count.")
    return chunks, embeddings


def ensure_document_index(document):
    if document["chunks"] and document["embeddings"]:
        return
    file_path = document["path"]
    if not file_path.exists():
        raise FileNotFoundError(f"Document not found: {document['filename']}")
    reader = PdfReader(str(file_path))
    text = "\n".join(page.extract_text() or "" for page in reader.pages)
    if not text.strip():
        raise ValueError(f"No readable text in {document['filename']}")
    chunks, embeddings = create_document_index(text)
    document["chunks"], document["embeddings"] = chunks, embeddings
    print(f"Indexed {document['filename']}: {len(chunks)} chunks")


def ensure_default_document_index():
    global default_chunks, default_embeddings
    if default_chunks and default_embeddings:
        return
    if not PDF_PATH.exists():
        raise FileNotFoundError("No uploaded documents or default sample PDF found.")
    reader = PdfReader(str(PDF_PATH))
    text = "\n".join(page.extract_text() or "" for page in reader.pages)
    if not text.strip():
        raise ValueError("Default PDF has no readable text.")
    default_chunks, default_embeddings = create_document_index(text)


def get_analytics_document_text(selected_document_ids=None):
    document_texts = []
    if selected_document_ids is not None:
        if not selected_document_ids:
            raise HTTPException(status_code=400, detail="Please select at least one document.")
        selected_documents = []
        for document_id in selected_document_ids:
            document = documents.get(document_id)
            if document is None:
                raise HTTPException(status_code=404, detail=f"Document not found: {document_id}")
            selected_documents.append(document)
    else:
        selected_documents = list(documents.values())

    if selected_documents:
        for document in selected_documents:
            file_path = document["path"]
            if not file_path.exists():
                continue
            reader = PdfReader(str(file_path))
            extracted_text = "\n".join(page.extract_text() or "" for page in reader.pages)
            if extracted_text.strip():
                document_texts.append({"filename": document["filename"], "text": extracted_text})
    elif selected_document_ids is None and PDF_PATH.exists():
        reader = PdfReader(str(PDF_PATH))
        extracted_text = "\n".join(page.extract_text() or "" for page in reader.pages)
        if extracted_text.strip():
            document_texts.append({"filename": PDF_PATH.name, "text": extracted_text})

    if not document_texts:
        raise HTTPException(status_code=404, detail="No readable business documents found.")
    return document_texts


def parse_gemini_json(response_text):
    if not response_text:
        raise ValueError("Gemini returned an empty response.")
    cleaned = response_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start < 0 or end < 0:
        raise ValueError("Gemini did not return valid JSON.")
    result = json.loads(cleaned[start:end + 1])
    if not isinstance(result, dict):
        raise ValueError("Invalid response format.")
    return result


def valid_chart_items(value, label_key):
    cleaned = []
    if not isinstance(value, list):
        return cleaned
    for item in value:
        if not isinstance(item, dict):
            continue
        label = item.get(label_key)
        number = item.get("sales", item.get("value", item.get("amount")))
        if (isinstance(label, str) and label.strip()
                and isinstance(number, (int, float)) and not isinstance(number, bool)
                and number >= 0):
            cleaned.append({"label": label.strip(), "value": float(number)})
    return cleaned


def money(value, currency="INR"):
    if value is None:
        return "Not available"
    amount = f"{value:,.0f}"
    return f"₹ {amount}" if currency.upper() == "INR" else f"{currency} {amount}"


def make_line_chart(items):
    drawing = Drawing(490, 225)
    chart = HorizontalLineChart()
    chart.x, chart.y, chart.width, chart.height = 48, 42, 405, 145
    chart.data = [tuple(item["value"] for item in items)]
    chart.categoryAxis.categoryNames = [item["label"] for item in items]
    chart.categoryAxis.labels.boxAnchor = "ne"
    chart.categoryAxis.labels.angle = 25
    chart.categoryAxis.labels.fontName = "BizChatNoto"
    chart.categoryAxis.labels.fontSize = 7
    chart.valueAxis.labels.fontName = "BizChatNoto"
    chart.valueAxis.labels.fontSize = 7
    chart.valueAxis.labelTextFormat = lambda value: f"{value/100000:.1f}L"
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueMax = max(max(i["value"] for i in items) * 1.15, 1)
    chart.valueAxis.visibleGrid = True
    chart.lines[0].strokeColor = PURPLE
    chart.lines[0].strokeWidth = 2.5
    chart.lines[0].symbol = None
    drawing.add(chart)
    return drawing


def make_pie_chart(items):
    drawing = Drawing(490, 235)
    chart = Pie()
    chart.x, chart.y, chart.width, chart.height = 125, 20, 190, 190
    chart.data = [item["value"] for item in items]
    chart.labels = [
        f"{item['label']} ({item['value']/sum(x['value'] for x in items)*100:.1f}%)"
        if sum(x["value"] for x in items) else item["label"] for item in items
    ]
    chart.sideLabels = True
    chart.slices.strokeWidth = 0.8
    palette = ["#5B3CC4", "#9279DE", "#B8A9EC", "#403078", "#7966B5", "#D8D0F5"]
    for index in range(len(items)):
        chart.slices[index].fillColor = colors.HexColor(palette[index % len(palette)])
    drawing.add(chart)
    return drawing


def make_bar_chart(items):
    drawing = Drawing(490, 245)
    chart = VerticalBarChart()
    chart.x, chart.y, chart.width, chart.height = 48, 52, 405, 155
    chart.data = [tuple(item["value"] for item in items)]
    chart.categoryAxis.categoryNames = [item["label"] for item in items]
    chart.categoryAxis.labels.fontName = "BizChatNoto"
    chart.categoryAxis.labels.fontSize = 8
    chart.categoryAxis.labels.angle = 20
    chart.valueAxis.labels.fontName = "BizChatNoto"
    chart.valueAxis.labels.fontSize = 7
    chart.valueAxis.labelTextFormat = lambda value: f"{value/100000:.1f}L"
    chart.valueAxis.valueMin = 0
    chart.valueAxis.valueMax = max(max(i["value"] for i in items) * 1.18, 1)
    chart.valueAxis.visibleGrid = True
    chart.bars[0].fillColor = colors.HexColor("#8B75D7")
    chart.bars[0].strokeColor = PURPLE
    chart.barWidth = min(32, 260 / max(len(items), 1))
    drawing.add(chart)
    return drawing


def report_styles():
    base = getSampleStyleSheet()
    return {
        "cover": ParagraphStyle(
            "BizCover", fontName="BizChatNoto-Bold", fontSize=27, leading=34,
            textColor=WHITE, alignment=TA_LEFT, spaceAfter=10
        ),
        "cover_sub": ParagraphStyle(
            "BizCoverSub", fontName="BizChatNoto", fontSize=12, leading=19,
            textColor=MUTED
        ),
        "title": ParagraphStyle(
            "BizTitle", fontName="BizChatNoto-Bold", fontSize=20, leading=25,
            textColor=PURPLE_DARK, spaceAfter=8
        ),
        "section": ParagraphStyle(
            "BizSection", fontName="BizChatNoto-Bold", fontSize=13, leading=18,
            textColor=PURPLE, spaceBefore=10, spaceAfter=7, keepWithNext=True
        ),
        "sub": ParagraphStyle(
            "BizSub", fontName="BizChatNoto-Bold", fontSize=10, leading=14,
            textColor=INK, spaceBefore=5, spaceAfter=4, keepWithNext=True
        ),
        "body": ParagraphStyle(
            "BizBody", fontName="BizChatNoto", fontSize=8.7, leading=13.5,
            textColor=INK, spaceAfter=6
        ),
        "small": ParagraphStyle(
            "BizSmall", fontName="BizChatNoto", fontSize=7.3, leading=10,
            textColor=MUTED
        ),
        "kpi_label": ParagraphStyle(
            "BizKpiLabel", fontName="BizChatNoto", fontSize=7.2,
            textColor=MUTED, alignment=TA_LEFT
        ),
        "kpi_value": ParagraphStyle(
            "BizKpiValue", fontName="BizChatNoto-Bold", fontSize=13,
            leading=17, textColor=PURPLE_DARK, alignment=TA_LEFT
        )
    }


def draw_page(canvas, doc):
    canvas.saveState()
    width, height = A4
    page = canvas.getPageNumber()
    if page > 1:
        canvas.setStrokeColor(BORDER)
        canvas.setLineWidth(0.6)
        canvas.line(17 * mm, height - 13 * mm, width - 17 * mm, height - 13 * mm)
        canvas.setFont("BizChatNoto-Bold", 8)
        canvas.setFillColor(PURPLE)
        canvas.drawString(17 * mm, height - 10 * mm, "BIZCHAT | BUSINESS INTELLIGENCE")
        canvas.setStrokeColor(BORDER)
        canvas.line(17 * mm, 13 * mm, width - 17 * mm, 13 * mm)
        canvas.setFont("BizChatNoto", 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(17 * mm, 8 * mm, "Confidential business analysis")
        canvas.drawRightString(width - 17 * mm, 8 * mm, f"Page {page}")
    canvas.restoreState()


def make_kpi_table(kpis, styles):
    keys = [
        ("Total Revenue", "total_sales"),
        ("Total Expenses", "total_expenses"),
        ("Net Profit", "total_profit"),
        ("Profit Margin", "profit_margin")
    ]
    cells = []
    for label, key in keys:
        value = kpis.get(key)
        if key == "profit_margin":
            display = f"{value:.1f}%" if isinstance(value, (int, float)) else "Not available"
        else:
            display = money(value) if isinstance(value, (int, float)) else "Not available"
        cells.append([
            Paragraph(label.upper(), styles["kpi_label"]),
            Spacer(1, 3),
            Paragraph(escape(display), styles["kpi_value"])
        ])
    table = Table([cells], colWidths=[42 * mm] * 4, rowHeights=[25 * mm])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), PALE),
        ("BOX", (0, 0), (-1, -1), 0.6, BORDER),
        ("INNERGRID", (0, 0), (-1, -1), 0.6, BORDER),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5)
    ]))
    return table


def add_markdown_report(story, report_text, styles):
    for raw_line in report_text.splitlines():
        line = raw_line.strip()
        if not line:
            story.append(Spacer(1, 3))
        elif line.startswith("#"):
            heading = line.lstrip("#").strip()
            story.append(Paragraph(format_report_text(heading), styles["section"]))
        elif line.startswith(("- ", "* ")):
            story.append(Paragraph("• " + format_report_text(line[2:].strip()), styles["body"]))
        elif re.match(r"^\d+[\.)]\s+", line):
            item = re.sub(r"^\d+[\.)]\s+", "", line)
            story.append(Paragraph("• " + format_report_text(item), styles["body"]))
        else:
            story.append(Paragraph(format_report_text(line), styles["body"]))


@app.get("/")
def home():
    return {"message": "Welcome to BizChat!", "status": "Backend is running"}


@app.get("/health")
def health():
    return {
        "status": "ok",
        "total_documents": len(documents),
        "total_chunks": sum(document["total_chunks"] for document in documents.values())
    }


@app.get("/documents")
def get_documents():
    return [{
        "id": document["id"], "filename": document["filename"],
        "pages": document["pages"], "total_chunks": document["total_chunks"],
        "created_at": document["created_at"], "size": document["size"],
        "status": "Completed" if document["path"].exists() else "Missing"
    } for document in documents.values()]


@app.post("/upload")
async def upload_document(file: UploadFile = File(...)):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Please upload a PDF file.")
    if client is None:
        raise HTTPException(status_code=500, detail="Gemini API key is missing.")
    contents = await file.read()
    try:
        if not contents.startswith(b"%PDF-"):
            raise HTTPException(status_code=400, detail="Invalid PDF file.")
        reader, extracted_text = extract_pdf_text(contents)
        document_id = uuid.uuid4().hex
        uploaded_path = UPLOAD_DIR / f"{document_id}.pdf"
        uploaded_path.write_bytes(contents)
        try:
            chunks, embeddings = create_document_index(extracted_text)
            document = {
                "id": document_id, "filename": Path(file.filename).name,
                "pages": len(reader.pages), "total_chunks": len(chunks),
                "created_at": datetime.now().isoformat(timespec="seconds"),
                "size": len(contents), "path": uploaded_path,
                "chunks": chunks, "embeddings": embeddings
            }
            documents[document_id] = document
            try:
                save_metadata()
            except Exception:
                documents.pop(document_id, None)
                raise
        except Exception:
            if uploaded_path.exists():
                uploaded_path.unlink()
            raise
        return {
            "message": "Document uploaded and indexed successfully!",
            "id": document_id, "filename": file.filename,
            "pages": len(reader.pages), "total_chunks": len(chunks),
            "total_documents": len(documents)
        }
    except HTTPException:
        raise
    except Exception as exc:
        print("Upload Error:", repr(exc))
        raise HTTPException(status_code=503, detail=f"Document processing failed: {str(exc)}")
    finally:
        await file.close()


@app.delete("/documents/{document_id}")
def delete_document(document_id: str):
    document = documents.get(document_id)
    if document is None:
        raise HTTPException(status_code=404, detail="Document not found.")
    try:
        if document["path"].exists():
            document["path"].unlink()
        del documents[document_id]
        save_metadata()
        return {
            "message": "Document deleted successfully!",
            "deleted_id": document_id, "total_documents": len(documents)
        }
    except Exception as exc:
        print("Delete Error:", repr(exc))
        raise HTTPException(status_code=500, detail=f"Document deletion failed: {str(exc)}")


@app.post("/chat")
def chat(request: ChatRequest):
    if client is None:
        raise HTTPException(status_code=500, detail="Gemini API key is missing. Check backend/.env")
    if not request.question.strip():
        raise HTTPException(status_code=400, detail="Please enter a question.")
    try:
        all_results = []
        if request.selected_document_ids is not None:
            if not request.selected_document_ids:
                raise HTTPException(status_code=400, detail="Please select at least one document.")
            selected_documents = []
            for document_id in request.selected_document_ids:
                document = documents.get(document_id)
                if document is None:
                    raise HTTPException(status_code=404, detail=f"Document not found: {document_id}")
                selected_documents.append(document)
        else:
            selected_documents = list(documents.values())

        if selected_documents:
            for document in selected_documents:
                ensure_document_index(document)
                results = retrieve_relevant_chunks(
                    request.question, document["chunks"], document["embeddings"], top_k=3
                )
                for score, chunk in results:
                    all_results.append({"score": score, "chunk": chunk, "filename": document["filename"]})
        elif request.selected_document_ids is not None:
            raise HTTPException(status_code=404, detail="No selected documents are available.")
        else:
            ensure_default_document_index()
            results = retrieve_relevant_chunks(
                request.question, default_chunks, default_embeddings, top_k=3
            )
            for score, chunk in results:
                all_results.append({"score": score, "chunk": chunk, "filename": PDF_PATH.name})

        if not all_results:
            raise HTTPException(status_code=404, detail="No relevant information found.")
        all_results.sort(key=lambda item: float(item["score"]), reverse=True)
        selected_results = all_results[:5]
        retrieved_text = "\n\n".join(
            f"SOURCE DOCUMENT: {item['filename']}\nINFORMATION: {item['chunk']}"
            for item in selected_results
        )
        prompt = f"""
You are BizChat, an intelligent business document assistant.
Answer using only the retrieved PDF information. Do not invent facts.
Use multiple PDFs when relevant. Compare figures accurately.
Do not include source filenames or citations in the answer.
If information is unavailable, say so. Use clear headings and bullets.
Preserve currency symbols and numerical values.

RETRIEVED DOCUMENT INFORMATION:
{retrieved_text}

USER QUESTION:
{request.question}
"""
        response = generate_ai_content(prompt)
        return {
            "answer": response.text or "No answer returned.",
            "sources": list(dict.fromkeys(item["filename"] for item in selected_results)),
            "documents_searched": len(selected_documents) if selected_documents else 1
        }
    except HTTPException:
        raise
    except Exception as exc:
        print("Chat Error:", repr(exc))
        raise HTTPException(status_code=503, detail=f"Chat processing failed: {str(exc)}")


@app.post("/analytics")
def get_analytics(request: AnalyticsRequest):
    try:
        document_texts = get_analytics_document_text(request.selected_document_ids)
        combined_text = "\n\n".join(
            f"DOCUMENT: {doc['filename']}\n{doc['text']}" for doc in document_texts
        )
        prompt = f"""
Analyze the business documents. Return ONLY JSON:
{{
 "currency":"INR",
 "sales_by_period":[{{"period":"January","sales":580000}}],
 "business_insights":["Supported insight"]
}}
Extract only actual figures. Never invent or estimate missing values.
Use numeric sales without currency symbols. Keep original period names.
If monthly sales are unavailable return []. Include only supported insights.
DOCUMENTS:
{combined_text}
"""
        result = parse_gemini_json(generate_ai_content(prompt).text)
        raw_sales = result.get("sales_by_period", [])
        if not isinstance(raw_sales, list):
            raise ValueError("Invalid sales data returned by Gemini.")
        sales_data = []
        for item in raw_sales:
            if not isinstance(item, dict):
                continue
            period, sales = item.get("period"), item.get("sales")
            if (isinstance(period, str) and period.strip()
                    and isinstance(sales, (int, float)) and not isinstance(sales, bool)
                    and sales >= 0):
                sales_data.append({"period": period.strip(), "sales": sales})
        total = sum(item["sales"] for item in sales_data)
        count = len(sales_data)
        highest = max(sales_data, key=lambda item: item["sales"]) if sales_data else None
        insights = result.get("business_insights", [])
        if not isinstance(insights, list):
            insights = []
        return {
            "currency": result.get("currency", "INR"),
            "documents_analyzed": [doc["filename"] for doc in document_texts],
            "sales_by_period": sales_data, "total_sales": round(total, 2),
            "average_sales": round(total / count, 2) if count else 0,
            "highest_sales_period": highest, "months_analyzed": count,
            "business_insights": [str(x) for x in insights if isinstance(x, str) and x.strip()]
        }
    except HTTPException:
        raise
    except Exception as exc:
        print("Analytics Error:", repr(exc))
        raise HTTPException(status_code=503, detail=f"Analytics processing failed: {str(exc)}")


@app.post("/compare")
def compare_documents(request: CompareRequest):
    if len(request.selected_document_ids) != 2 or len(set(request.selected_document_ids)) != 2:
        raise HTTPException(status_code=400, detail="Please select exactly two different documents to compare.")
    try:
        document_texts = get_analytics_document_text(request.selected_document_ids)
        if len(document_texts) != 2:
            raise HTTPException(status_code=404, detail="Both selected documents must be available and readable.")
        prompt = f"""
Compare these two business reports. Use only supported facts. Do not assume periods are consecutive.
Return ONLY JSON:
{{
 "document_a":{{"total_sales":null,"total_expenses":null,"total_profit":null,"profit_margin":null,
 "monthly_sales":[],"category_performance":[],"regional_performance":[],"key_findings":[]}},
 "document_b":{{"total_sales":null,"total_expenses":null,"total_profit":null,"profit_margin":null,
 "monthly_sales":[],"category_performance":[],"regional_performance":[],"key_findings":[]}},
 "overall_observations":[]
}}
Numeric values only, null if unavailable. Do not calculate missing totals from partial data.
If sales and expenses are both explicit, profit may be sales minus expenses.
DOCUMENT A: {document_texts[0]['filename']}
{document_texts[0]['text']}
DOCUMENT B: {document_texts[1]['filename']}
{document_texts[1]['text']}
"""
        result = parse_gemini_json(generate_ai_content(prompt).text)

        def number(value):
            return round(float(value), 2) if isinstance(value, (int, float)) and not isinstance(value, bool) else None

        def clean_report(report):
            report = report if isinstance(report, dict) else {}
            sales, expenses = number(report.get("total_sales")), number(report.get("total_expenses"))
            profit = number(report.get("total_profit"))
            if sales is not None and expenses is not None:
                profit = round(sales - expenses, 2)
            margin = number(report.get("profit_margin"))
            if margin is None and profit is not None and sales not in (None, 0):
                margin = round(profit / sales * 100, 2)
            return {
                "total_sales": sales, "total_expenses": expenses, "total_profit": profit,
                "profit_margin": margin,
                "monthly_sales": report.get("monthly_sales") if isinstance(report.get("monthly_sales"), list) else [],
                "category_performance": report.get("category_performance") if isinstance(report.get("category_performance"), list) else [],
                "regional_performance": report.get("regional_performance") if isinstance(report.get("regional_performance"), list) else [],
                "key_findings": [str(x) for x in report.get("key_findings", []) if isinstance(x, str)]
            }

        a, b = clean_report(result.get("document_a")), clean_report(result.get("document_b"))

        def diff(key):
            return round(b[key] - a[key], 2) if a[key] is not None and b[key] is not None else None

        def pct(key):
            if a[key] in (None, 0) or b[key] is None:
                return None
            return round((b[key] - a[key]) / abs(a[key]) * 100, 2)

        observations = result.get("overall_observations", [])
        return {
            "documents_compared": [doc["filename"] for doc in document_texts],
            "document_a": a, "document_b": b,
            "comparison": {
                "sales_difference_b_minus_a": diff("total_sales"),
                "sales_change_percent": pct("total_sales"),
                "expenses_difference_b_minus_a": diff("total_expenses"),
                "profit_difference_b_minus_a": diff("total_profit"),
                "profit_change_percent": pct("total_profit"),
                "profit_margin_difference_percentage_points": diff("profit_margin")
            },
            "overall_observations": [str(x) for x in observations if isinstance(x, str)]
        }
    except HTTPException:
        raise
    except Exception as exc:
        print("Document Comparison Error:", repr(exc))
        raise HTTPException(status_code=503, detail=f"Document comparison failed: {str(exc)}")


@app.post("/reports/generate")
def generate_business_report(request: ReportRequest):
    if not request.selected_document_ids:
        raise HTTPException(status_code=400, detail="Please select at least one document.")
    try:
        document_texts = get_analytics_document_text(request.selected_document_ids)
        combined_text = "\n\n".join(
            f"DOCUMENT: {doc['filename']}\n{doc['text']}" for doc in document_texts
        )
        prompt = f"""
You are BizChat, a professional business intelligence analyst.
Prepare a polished, concise management report using ONLY facts supported by the source documents.
Return ONLY valid JSON with this exact structure:
{{
 "report_title":"Business Performance Report",
 "reporting_period":"Period stated in source or Not specified",
 "currency":"INR",
 "kpis":{{"total_sales":null,"total_expenses":null,"total_profit":null,"profit_margin":null,
 "total_orders":null,"total_customers":null}},
 "report_text":"Markdown with Executive Summary, Business Performance, Financial Analysis, Key Findings, Business Insights, Recommendations and Conclusion.",
 "monthly_sales":[{{"period":"January","sales":123}}],
 "category_performance":[{{"category":"Category name","sales":123}}],
 "regional_performance":[{{"region":"Region name","sales":123}}]
}}
Rules:
- Use null for unavailable KPI values. Never invent or estimate.
- Numeric chart values must be source-supported numbers only.
- Do not add chart data that is not explicitly present in the documents.
- Category and region values must be comparable sales values, not mixed percentages and amounts.
- If data is absent, use empty arrays.
- Keep recommendations clearly connected to documented findings.
- If multiple documents conflict, explain the conflict; do not silently choose one.
- Return JSON only, no Markdown fences.
SOURCE DOCUMENTS:
{combined_text}
"""
        result = parse_gemini_json(generate_ai_content(prompt).text)
        report_text = result.get("report_text", "")
        if not isinstance(report_text, str) or not report_text.strip():
            raise ValueError("Gemini returned an empty report.")

        monthly = valid_chart_items(result.get("monthly_sales"), "period")
        categories = valid_chart_items(result.get("category_performance"), "category")
        regions = valid_chart_items(result.get("regional_performance"), "region")
        kpis = result.get("kpis") if isinstance(result.get("kpis"), dict) else {}
        currency = str(result.get("currency", "INR"))
        title = str(result.get("report_title", "Business Performance Report"))
        period = str(result.get("reporting_period", "Not specified"))

        styles = report_styles()
        buffer = BytesIO()
        doc = SimpleDocTemplate(
            buffer, pagesize=A4, rightMargin=17*mm, leftMargin=17*mm,
            topMargin=21*mm, bottomMargin=20*mm,
            title="BizChat Business Intelligence Report",
            author="BizChat"
        )
        story = []

        cover_panel = Table([[
            Paragraph("BIZCHAT", ParagraphStyle(
                "Brand", fontName="BizChatNoto-Bold", fontSize=12,
                textColor=colors.HexColor("#DCD3F6"), tracking=2
            )),
            Paragraph("BUSINESS INTELLIGENCE", ParagraphStyle(
                "Tag", fontName="BizChatNoto", fontSize=7,
                textColor=colors.HexColor("#E9E3FA"), alignment=TA_RIGHT
            ))
        ]], colWidths=[85*mm, 85*mm])
        cover_panel.setStyle(TableStyle([
            ("BACKGROUND", (0,0), (-1,-1), PURPLE_DARK),
            ("LEFTPADDING", (0,0), (-1,-1), 13),
            ("RIGHTPADDING", (0,0), (-1,-1), 13),
            ("TOPPADDING", (0,0), (-1,-1), 13),
            ("BOTTOMPADDING", (0,0), (-1,-1), 13),
            ("VALIGN", (0,0), (-1,-1), "MIDDLE")
        ]))
        story += [Spacer(1, 27*mm), cover_panel, Spacer(1, 27*mm)]
        cover_title = ParagraphStyle(
            "CoverTitle", fontName="BizChatNoto-Bold", fontSize=28,
            leading=36, textColor=PURPLE_DARK, spaceAfter=12
        )
        story.append(Paragraph(escape(title), cover_title))
        story.append(Paragraph("Management Analysis & Performance Review", styles["cover_sub"]))
        story.append(Spacer(1, 15*mm))
        cover_info = [
            ["REPORTING PERIOD", period],
            ["GENERATED ON", datetime.now().strftime("%d %B %Y, %I:%M %p")],
            ["SOURCE DOCUMENTS", str(len(document_texts))]
        ]
        info_table = Table(cover_info, colWidths=[48*mm, 105*mm])
        info_table.setStyle(TableStyle([
            ("FONTNAME", (0,0), (0,-1), "BizChatNoto-Bold"),
            ("FONTNAME", (1,0), (1,-1), "BizChatNoto"),
            ("FONTSIZE", (0,0), (-1,-1), 8),
            ("TEXTCOLOR", (0,0), (0,-1), PURPLE),
            ("TEXTCOLOR", (1,0), (1,-1), INK),
            ("BACKGROUND", (0,0), (-1,-1), PALE),
            ("GRID", (0,0), (-1,-1), 0.5, BORDER),
            ("TOPPADDING", (0,0), (-1,-1), 10),
            ("BOTTOMPADDING", (0,0), (-1,-1), 10),
            ("LEFTPADDING", (0,0), (-1,-1), 10)
        ]))
        story.append(info_table)
        story.append(Spacer(1, 35*mm))
        story.append(Paragraph(
            "Prepared from selected business documents. Figures and findings are limited to the information available in those sources.",
            styles["small"]
        ))
        story.append(PageBreak())
        story.append(Paragraph("Executive Dashboard", styles["title"]))
        story.append(Paragraph(
            "A high-level view of the key financial and operating measures available in the selected documents.",
            styles["body"]
        ))
        story.append(make_kpi_table(kpis, styles))
        story.append(Spacer(1, 8))
        for document in document_texts:
            story.append(Paragraph("SOURCE  •  " + escape(document["filename"]), styles["small"]))
        story.append(Spacer(1, 8))
        story.append(HRFlowable(width="100%", color=BORDER, thickness=0.8))
        story.append(Paragraph("Business Analysis", styles["section"]))
        add_markdown_report(story, report_text, styles)
        story.append(PageBreak())

        
        story.append(Paragraph("Business Performance", styles["title"]))
        story.append(Paragraph(
            "Visual analysis of source-supported values. Missing chart data is intentionally not estimated.",
            styles["body"]
        ))
        chart_count = 0
        if monthly:
            story.append(KeepTogether([
                Paragraph("Monthly Sales Trend", styles["section"]),
                Paragraph("Sales by reporting period", styles["small"]),
                make_line_chart(monthly)
            ]))
            chart_count += 1
        if categories:
            story.append(KeepTogether([
                Paragraph("Category Performance", styles["section"]),
                Paragraph("Share of category sales", styles["small"]),
                make_pie_chart(categories)
            ]))
            chart_count += 1
        if regions:
            story.append(KeepTogether([
                Paragraph("Regional Performance", styles["section"]),
                Paragraph("Sales by region", styles["small"]),
                make_bar_chart(regions)
            ]))
            chart_count += 1
        if chart_count == 0:
            story.append(Paragraph(
                "No charts were generated because the selected source documents did not contain sufficient comparable numerical data.",
                styles["body"
                ]
            ))

        # Detailed data tables
        if monthly or categories or regions:
            story.append(PageBreak())
            story.append(Paragraph("Supporting Data", styles["title"]))

            def add_data_table(section_title, items):
                if not items:
                    return
                rows = [["Category / Period", "Sales Value"]]
                rows.extend([[item["label"], money(item["value"], currency)] for item in items])
                table = Table(rows, colWidths=[90*mm, 65*mm], repeatRows=1)
                table.setStyle(TableStyle([
                    ("BACKGROUND", (0,0), (-1,0), PURPLE_DARK),
                    ("TEXTCOLOR", (0,0), (-1,0), WHITE),
                    ("FONTNAME", (0,0), (-1,0), "BizChatNoto-Bold"),
                    ("FONTNAME", (0,1), (-1,-1), "BizChatNoto"),
                    ("FONTSIZE", (0,0), (-1,-1), 8),
                    ("ROWBACKGROUNDS", (0,1), (-1,-1), [WHITE, PALE]),
                    ("GRID", (0,0), (-1,-1), 0.4, BORDER),
                    ("ALIGN", (1,1), (1,-1), "RIGHT"),
                    ("TOPPADDING", (0,0), (-1,-1), 7),
                    ("BOTTOMPADDING", (0,0), (-1,-1), 7),
                    ("LEFTPADDING", (0,0), (-1,-1), 8)
                ]))
                story.append(Paragraph(section_title, styles["section"]))
                story.append(table)
                story.append(Spacer(1, 7))

            add_data_table("Monthly Sales", monthly)
            add_data_table("Category Sales", categories)
            add_data_table("Regional Sales", regions)

        doc.build(story, onFirstPage=draw_page, onLaterPages=draw_page)
        buffer.seek(0)
        filename = "BizChat_Business_Intelligence_Report.pdf"
        return StreamingResponse(
            buffer, media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'}
        )
    except HTTPException:
        raise
    except Exception as exc:
        print("Report Generation Error:", repr(exc))
        message = str(exc)
        if any(term in message.lower() for term in ("503", "unavailable", "high demand", "429")):
            message = "Gemini is temporarily busy. Please retry in a minute. The request was retried automatically."
        raise HTTPException(status_code=503, detail=f"Report generation failed: {message}")
