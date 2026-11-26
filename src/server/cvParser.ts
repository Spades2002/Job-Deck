import path from 'path';
import mammoth from 'mammoth';
import { PDFParse } from 'pdf-parse';

const MAX_CV_BYTES = 10 * 1024 * 1024; // 10 MB

export const PDF_MIME = 'application/pdf';
export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export interface ParsedCvUpload {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  buffer: Buffer;
  extractedText: string;
}

export function sanitizeCvFilename(rawName: string, fallbackExt: '.pdf' | '.docx'): string {
  const base = path.basename(rawName || '').replace(/[\r\n\0"\\/:*?<>|]+/g, '_').trim();
  if (!base) return `cv${fallbackExt}`;
  if (!/\.(pdf|docx)$/i.test(base)) {
    return `${base}${fallbackExt}`;
  }
  return base.slice(0, 180);
}

function cleanExtractedText(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    // Remove pdf-parse page footer markers like "-- 1 of 2 --"
    .replace(/^--\s*\d+\s+of\s+\d+\s*--$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function parseUploadedCv(params: {
  filename: string;
  mimeType?: string;
  dataBase64: string;
}): Promise<ParsedCvUpload> {
  const rawB64 = String(params.dataBase64 || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!rawB64) {
    throw new Error('Uploaded CV file is empty.');
  }

  const buffer = Buffer.from(rawB64, 'base64');
  if (buffer.length === 0) {
    throw new Error('Uploaded CV file is empty.');
  }
  if (buffer.length > MAX_CV_BYTES) {
    throw new Error('CV file exceeds the 10 MB limit.');
  }

  const lowerName = String(params.filename || '').toLowerCase();
  const isPdfMagic = buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  const isZipMagic =
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06);

  const isPdf = lowerName.endsWith('.pdf') || params.mimeType === PDF_MIME || isPdfMagic;
  const isDocx =
    !isPdf &&
    (lowerName.endsWith('.docx') || params.mimeType === DOCX_MIME || isZipMagic);

  if (isPdf) {
    if (!isPdfMagic) {
      throw new Error('Invalid PDF file header. Please upload a valid PDF.');
    }
    const safeName = sanitizeCvFilename(params.filename, '.pdf');
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      const extractedText = cleanExtractedText(result.text || '');
      if (!extractedText) {
        throw new Error(
          'No selectable text could be extracted from this PDF. If it is a scanned image PDF, export a text-based PDF or DOCX.'
        );
      }
      return {
        filename: safeName,
        mimeType: PDF_MIME,
        sizeBytes: buffer.length,
        buffer,
        extractedText,
      };
    } finally {
      await parser.destroy().catch(() => undefined);
    }
  }

  if (isDocx) {
    if (!isZipMagic) {
      throw new Error('Invalid DOCX file. Please upload a valid .docx document.');
    }
    const safeName = sanitizeCvFilename(params.filename, '.docx');
    const result = await mammoth.extractRawText({ buffer });
    const extractedText = cleanExtractedText(result.value || '');
    if (!extractedText) {
      throw new Error('No text could be extracted from this DOCX document.');
    }
    return {
      filename: safeName,
      mimeType: DOCX_MIME,
      sizeBytes: buffer.length,
      buffer,
      extractedText,
    };
  }

  throw new Error('Unsupported file format. Please upload a PDF or DOCX CV.');
}
