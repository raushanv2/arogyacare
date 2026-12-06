import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { logger } from '../config/logger';
import { PdfGenerationError } from '../utils/errors';

export interface PrescriptionPdfData {
  clinic: {
    name?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    phone?: string | null;
    email?: string | null;
  };
  doctor: {
    fullName?: string | null;
    qualification?: string | null;
    specialization?: string | null;
    registrationNumber?: string | null;
  };
  patient: {
    patientCode?: string | null;
    fullName?: string | null;
    ageYears?: number | null;
    gender?: string | null;
    phone?: string | null;
    bloodGroup?: string | null;
    allergies?: string[] | null;
  };
  vitals?: {
    systolicBp?: number | null;
    diastolicBp?: number | null;
    pulseBpm?: number | null;
    temperatureF?: string | null;
    spo2Percent?: number | null;
    weightKg?: string | null;
    bmi?: string | null;
  } | null;
  prescription: {
    prescriptionNumber?: string | null;
    verificationCode?: string | null;
    issuedAt?: Date | string | null;
    chiefComplaints?: string | null;
    diagnosisTags?: string[] | null;
    examinationNotes?: string | null;
    advice?: string | null;
    followUpDate?: Date | string | null;
    items?: Array<{
      drugName?: string | null;
      genericName?: string | null;
      strength?: string | null;
      dosageForm?: string | null;
      frequency?: string | null;
      durationDays?: number | null;
      quantity?: number | null;
      foodInstruction?: string | null;
      instructions?: string | null;
    }> | null;
  };
}

export interface InvoicePdfData {
  clinic: {
    name?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    phone?: string | null;
    email?: string | null;
    gstin?: string | null;
  };
  patient: {
    patientCode?: string | null;
    fullName?: string | null;
    phone?: string | null;
    address?: string | null;
  };
  doctorName?: string | null;
  invoice: {
    invoiceNumber?: string | null;
    invoiceDate?: Date | string | null;
    status?: string | null;
    subtotal?: string | null;
    discountAmount?: string | null;
    taxableAmount?: string | null;
    cgstAmount?: string | null;
    sgstAmount?: string | null;
    igstAmount?: string | null;
    totalTaxAmount?: string | null;
    grandTotal?: string | null;
    paidAmount?: string | null;
    balanceDue?: string | null;
    items?: Array<{
      description?: string | null;
      hsnSacCode?: string | null;
      quantity?: number | null;
      unitPrice?: string | null;
      gstRatePercent?: string | null;
      taxAmount?: string | null;
      lineTotal?: string | null;
    }> | null;
    payments?: Array<{
      receiptNumber?: string | null;
      paidAt?: Date | string | null;
      mode?: string | null;
      amount?: string | null;
      referenceNumber?: string | null;
    }> | null;
  };
}

function safeDate(val?: Date | string | null): Date | null {
  if (!val) return null;
  const d = val instanceof Date ? val : new Date(val);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDateIso(val?: Date | string | null, fallback = ''): string {
  const d = safeDate(val);
  return d ? d.toISOString().slice(0, 10) : fallback;
}

export function computeAgeYears(dateOfBirth?: Date | string | null): number | null {
  const dob = safeDate(dateOfBirth);
  if (!dob) return null;
  const years = Math.floor((Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
  return years >= 0 ? years : null;
}

function formatClinicAddress(clinic: PrescriptionPdfData['clinic'] | InvoicePdfData['clinic']): string {
  const main = [clinic?.address, clinic?.city, clinic?.state]
    .map((v) => (v || '').trim())
    .filter(Boolean)
    .join(', ');
  const pin = (clinic?.pincode || '').trim();
  if (main && pin) return `${main} - ${pin}`;
  return main || pin || '';
}

function formatClinicContact(clinic: PrescriptionPdfData['clinic'] | InvoicePdfData['clinic']): string {
  const parts: string[] = [];
  if (clinic?.phone) parts.push(`Tel: ${clinic.phone}`);
  if (clinic?.email) parts.push(`Email: ${clinic.email}`);
  return parts.join(' | ');
}

function buildPdfWithPdfKit(draw: (doc: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    let settled = false;

    const fail = (err: unknown) => {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(Buffer.concat(chunks));
      }
    });
    doc.on('error', fail);

    try {
      draw(doc);
      // Must be invoked ONLY after all drawing/image calls complete.
      doc.end();
    } catch (err) {
      fail(err);
    }
  });
}

function drawRxTableHeader(doc: PDFKit.PDFDocument, y: number): number {
  doc.rect(40, y, 515, 22).fill('#0f172a');
  doc
    .fillColor('#ffffff')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text('#', 48, y + 7)
    .text('Medicine', 70, y + 7)
    .text('Dosage / Freq', 280, y + 7)
    .text('Duration', 380, y + 7)
    .text('Instructions', 445, y + 7);
  return y + 24;
}

export async function generatePrescriptionPdf(data: PrescriptionPdfData): Promise<Buffer> {
  try {
    const issuedDate = safeDate(data.prescription?.issuedAt) || new Date();
    const rxNumber = data.prescription?.prescriptionNumber || 'RX-PENDING';
    const verificationCode = data.prescription?.verificationCode || 'UNVERIFIED';
    const patientCode = data.patient?.patientCode || 'PT';

    let qrBuffer: Buffer | null = null;
    try {
      const qrPayload = JSON.stringify({
        rx: rxNumber,
        code: verificationCode,
        patient: patientCode,
        issued: issuedDate.toISOString(),
      });
      qrBuffer = await QRCode.toBuffer(qrPayload, { width: 92, margin: 1 });
    } catch (qrErr) {
      logger.warn({ err: qrErr, rxNumber }, 'QR code generation failed; continuing PDF without QR image');
    }

    return await buildPdfWithPdfKit((doc) => {
      const clinicName = data.clinic?.name || 'Clinic';
      const clinicAddress = formatClinicAddress(data.clinic);
      const clinicContact = formatClinicContact(data.clinic);
      const doctorName = data.doctor?.fullName || 'Attending Doctor';
      const doctorQual = data.doctor?.qualification || '';
      const doctorSpec = data.doctor?.specialization || '';
      const doctorReg = data.doctor?.registrationNumber || 'N/A';

      // Header
      doc.fillColor('#0f172a').fontSize(18).font('Helvetica-Bold').text(clinicName, 40, 38, { width: 290 });
      if (clinicAddress) {
        doc.fontSize(9).font('Helvetica').fillColor('#475569').text(clinicAddress, 40, 60, { width: 290 });
      }
      if (clinicContact) {
        doc.fontSize(9).font('Helvetica').fillColor('#475569').text(clinicContact, 40, 74, { width: 290 });
      }

      doc
        .font('Helvetica-Bold')
        .fillColor('#0f766e')
        .fontSize(12)
        .text(doctorName, 340, 38, { align: 'right', width: 215 });

      let docMetaY = 54;
      doc.font('Helvetica').fillColor('#334155').fontSize(9);
      if (doctorQual) {
        doc.text(doctorQual, 340, docMetaY, { align: 'right', width: 215 });
        docMetaY += 12;
      }
      if (doctorSpec) {
        doc.text(doctorSpec, 340, docMetaY, { align: 'right', width: 215 });
        docMetaY += 12;
      }
      doc.text(`Reg. No: ${doctorReg}`, 340, docMetaY, { align: 'right', width: 215 });

      doc.moveTo(40, 96).lineTo(555, 96).strokeColor('#cbd5e1').lineWidth(1).stroke();

      // Patient metadata box
      const ageText =
        typeof data.patient?.ageYears === 'number' && Number.isFinite(data.patient.ageYears)
          ? `${data.patient.ageYears} yrs`
          : 'Age N/A';
      const genderText = data.patient?.gender || 'N/A';
      const bloodGroupText = (data.patient?.bloodGroup || 'UNKNOWN')
        .replace('_POS', '+')
        .replace('_NEG', '-');
      const phoneText = data.patient?.phone || 'N/A';

      doc.rect(40, 106, 515, 58).fillAndStroke('#f8fafc', '#e2e8f0');
      doc
        .fillColor('#0f172a')
        .fontSize(10)
        .font('Helvetica-Bold')
        .text(`Patient: ${data.patient?.fullName || 'Patient'} (${patientCode})`, 50, 115, { width: 495 })
        .font('Helvetica')
        .fontSize(9)
        .text(
          `Age/Gender: ${ageText} / ${genderText} | Blood Group: ${bloodGroupText} | Phone: ${phoneText}`,
          50,
          131,
          { width: 495 }
        )
        .text(
          `Rx No: ${rxNumber} | Date: ${issuedDate.toISOString().slice(0, 10)}`,
          50,
          146,
          { width: 495 }
        );

      let y = 174;

      // Allergy alert banner
      const allergies = (data.patient?.allergies || []).filter(Boolean);
      if (allergies.length > 0) {
        doc.rect(40, y, 515, 22).fillAndStroke('#fef2f2', '#fca5a5');
        doc
          .fillColor('#b91c1c')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(`KNOWN ALLERGIES: ${allergies.join(', ')}`, 50, y + 6, { width: 495 });
        y += 30;
      }

      // Vitals summary line
      if (data.vitals) {
        const vitalParts: string[] = [];
        if (data.vitals.systolicBp && data.vitals.diastolicBp) {
          vitalParts.push(`BP: ${data.vitals.systolicBp}/${data.vitals.diastolicBp} mmHg`);
        }
        if (data.vitals.pulseBpm) vitalParts.push(`Pulse: ${data.vitals.pulseBpm} bpm`);
        if (data.vitals.temperatureF) vitalParts.push(`Temp: ${data.vitals.temperatureF} F`);
        if (data.vitals.spo2Percent) vitalParts.push(`SpO2: ${data.vitals.spo2Percent}%`);
        if (data.vitals.weightKg) vitalParts.push(`Wt: ${data.vitals.weightKg} kg`);
        if (data.vitals.bmi) vitalParts.push(`BMI: ${data.vitals.bmi}`);
        if (vitalParts.length > 0) {
          doc.fillColor('#334155').font('Helvetica-Bold').fontSize(9).text('Vitals: ', 40, y, { continued: true });
          doc.font('Helvetica').text(vitalParts.join('  |  '), { width: 475 });
          y = Math.max(y + 18, doc.y + 6);
        }
      }

      // Clinical summary
      const complaints = (data.prescription?.chiefComplaints || '').trim();
      if (complaints) {
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10).text('Chief Complaints:', 40, y);
        doc.font('Helvetica').fontSize(9).text(complaints, 145, y, { width: 410 });
        y = Math.max(y + 16, doc.y + 8);
      }

      const diagnosisTags = (data.prescription?.diagnosisTags || []).filter(Boolean);
      if (diagnosisTags.length > 0) {
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10).text('Diagnosis:', 40, y);
        doc.font('Helvetica').fontSize(9).text(diagnosisTags.join(', '), 145, y, { width: 410 });
        y = Math.max(y + 16, doc.y + 8);
      }

      const examNotes = (data.prescription?.examinationNotes || '').trim();
      if (examNotes) {
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10).text('Examination:', 40, y);
        doc.font('Helvetica').fontSize(9).text(examNotes, 145, y, { width: 410 });
        y = Math.max(y + 16, doc.y + 10);
      }

      // Rx Table
      const items = data.prescription?.items || [];
      y += 4;
      if (y > 650) {
        doc.addPage();
        y = 40;
      }

      doc.fillColor('#0f766e').font('Helvetica-Bold').fontSize(14).text('Rx', 40, y);
      y += 22;
      y = drawRxTableHeader(doc, y);

      if (items.length === 0) {
        doc.rect(40, y, 515, 24).fill('#f8fafc');
        doc
          .fillColor('#64748b')
          .font('Helvetica-Oblique')
          .fontSize(9)
          .text('No medicines prescribed (advice & clinical evaluation only).', 48, y + 7);
        y += 28;
      } else {
        items.forEach((item, index) => {
          const drugTitle = `${item.drugName || 'Medicine'}${item.strength ? ` (${item.strength})` : ''}`;
          const subTitle = `${item.dosageForm || 'TABLET'}${item.genericName ? ' - ' + item.genericName : ''}`;
          const foodText = (item.foodInstruction || 'AFTER_FOOD').replace(/_/g, ' ');
          const extraNote = item.instructions ? `\n${item.instructions}` : '';
          const qtyNote = item.quantity ? ` (Qty: ${item.quantity})` : '';
          const instrText = `${foodText}${qtyNote}${extraNote}`;
          const rowHeight = extraNote ? 34 : 28;

          if (y + rowHeight > 685) {
            doc.addPage();
            y = 40;
            y = drawRxTableHeader(doc, y);
          }

          if (index % 2 === 1) {
            doc.rect(40, y, 515, rowHeight).fill('#f8fafc');
          }

          doc
            .fillColor('#0f172a')
            .font('Helvetica-Bold')
            .fontSize(9)
            .text(String(index + 1), 48, y + 6)
            .text(drugTitle, 70, y + 5, { width: 205 })
            .font('Helvetica')
            .fillColor('#475569')
            .fontSize(8)
            .text(subTitle, 70, y + 17, { width: 205 })
            .fillColor('#0f172a')
            .fontSize(9)
            .text(item.frequency || '-', 280, y + 8, { width: 95 })
            .text(`${item.durationDays ?? 1} days`, 380, y + 8, { width: 60 })
            .fontSize(8)
            .text(instrText, 445, y + 5, { width: 105 });

          y += rowHeight;
        });
      }

      y += 14;
      const advice = (data.prescription?.advice || '').trim();
      if (advice) {
        if (y > 665) {
          doc.addPage();
          y = 40;
        }
        doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9).text('Advice:', 40, y);
        doc.font('Helvetica').text(advice, 90, y, { width: 465 });
        y = Math.max(y + 16, doc.y + 8);
      }

      const followUpStr = formatDateIso(data.prescription?.followUpDate);
      if (followUpStr) {
        if (y > 675) {
          doc.addPage();
          y = 40;
        }
        doc
          .fillColor('#0f766e')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(`Follow-up Date: ${followUpStr}`, 40, y);
        y = doc.y + 10;
      }

      // Ensure footer fits cleanly without colliding with body content
      if (y > 685) {
        doc.addPage();
      }
      const footerY = 700;
      doc.moveTo(40, footerY - 10).lineTo(555, footerY - 10).strokeColor('#e2e8f0').stroke();

      if (qrBuffer) {
        doc.image(qrBuffer, 40, footerY, { width: 76, height: 76 });
      }

      const textLeft = qrBuffer ? 124 : 40;
      doc
        .fillColor('#64748b')
        .font('Helvetica')
        .fontSize(8)
        .text('Scan QR to verify authenticity', textLeft, footerY + 12)
        .text(`Verification ID: ${verificationCode}`, textLeft, footerY + 25);

      doc
        .moveTo(395, footerY + 46)
        .lineTo(545, footerY + 46)
        .strokeColor('#334155')
        .stroke();
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(doctorName, 395, footerY + 52, { width: 150, align: 'center' })
        .font('Helvetica')
        .fontSize(8)
        .fillColor('#475569')
        .text(`Authorized Signature (${doctorReg})`, 395, footerY + 64, {
          width: 150,
          align: 'center',
        });
    });
  } catch (err) {
    logger.error({ err, rx: data.prescription?.prescriptionNumber }, 'Prescription PDF generation failed');
    throw new PdfGenerationError(
      err instanceof Error ? `Failed to generate prescription PDF: ${err.message}` : 'Failed to generate prescription PDF'
    );
  }
}

export async function generateInvoicePdf(data: InvoicePdfData): Promise<Buffer> {
  try {
    return await buildPdfWithPdfKit((doc) => {
      const clinicName = data.clinic?.name || 'Clinic';
      const clinicAddress = formatClinicAddress(data.clinic);
      const clinicContact = formatClinicContact(data.clinic);
      const invoiceNo = data.invoice?.invoiceNumber || 'INV-PENDING';
      const invoiceDateStr = formatDateIso(data.invoice?.invoiceDate, new Date().toISOString().slice(0, 10));

      // Header
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(18).text(clinicName, 40, 38, { width: 290 });
      doc.font('Helvetica').fontSize(9).fillColor('#475569');
      if (clinicAddress) {
        doc.text(clinicAddress, 40, 60, { width: 290 });
      }
      if (clinicContact) {
        doc.text(clinicContact, 40, 72, { width: 290 });
      }
      if (data.clinic?.gstin) {
        doc.font('Helvetica-Bold').text(`GSTIN: ${data.clinic.gstin}`, 40, 84);
      }

      doc
        .fillColor('#0f766e')
        .font('Helvetica-Bold')
        .fontSize(15)
        .text('TAX INVOICE / RECEIPT', 340, 38, { align: 'right', width: 215 })
        .fillColor('#0f172a')
        .fontSize(9)
        .text(`Invoice No: ${invoiceNo}`, 340, 60, { align: 'right', width: 215 })
        .font('Helvetica')
        .text(`Date: ${invoiceDateStr}`, 340, 73, { align: 'right', width: 215 })
        .text(`Status: ${data.invoice?.status || 'ISSUED'}`, 340, 86, { align: 'right', width: 215 });

      doc.moveTo(40, 105).lineTo(555, 105).strokeColor('#cbd5e1').stroke();

      // Bill To
      doc
        .fillColor('#0f172a')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text('Bill To:', 40, 116)
        .font('Helvetica')
        .fontSize(9)
        .text(`${data.patient?.fullName || 'Patient'} (${data.patient?.patientCode || 'PT'})`, 40, 130)
        .text(`Phone: ${data.patient?.phone || 'N/A'}`, 40, 143);
      if (data.doctorName) {
        doc.text(`Consulting Doctor: ${data.doctorName}`, 320, 130, { align: 'right', width: 235 });
      }

      // Table Header
      const drawInvoiceHeader = (topY: number) => {
        doc.rect(40, topY, 515, 22).fill('#0f172a');
        doc
          .fillColor('#ffffff')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text('Description', 48, topY + 7)
          .text('SAC/HSN', 240, topY + 7)
          .text('Qty', 300, topY + 7)
          .text('Rate', 340, topY + 7)
          .text('GST %', 405, topY + 7)
          .text('Tax', 450, topY + 7)
          .text('Total', 500, topY + 7);
        return topY + 24;
      };

      let y = drawInvoiceHeader(172);
      const items = data.invoice?.items || [];

      items.forEach((item, i) => {
        const rowH = 22;
        if (y + rowH > 700) {
          doc.addPage();
          y = drawInvoiceHeader(40);
        }
        if (i % 2 === 1) {
          doc.rect(40, y, 515, rowH).fill('#f8fafc');
        }
        doc
          .fillColor('#0f172a')
          .font('Helvetica')
          .fontSize(9)
          .text(item.description || 'Service', 48, y + 6, { width: 188 })
          .text(item.hsnSacCode || '-', 240, y + 6)
          .text(String(item.quantity ?? 1), 300, y + 6)
          .text(item.unitPrice || '0.00', 340, y + 6)
          .text(`${item.gstRatePercent || '0.00'}%`, 405, y + 6)
          .text(item.taxAmount || '0.00', 450, y + 6)
          .text(item.lineTotal || '0.00', 500, y + 6);
        y += rowH;
      });

      // Totals block
      y += 14;
      if (y > 600) {
        doc.addPage();
        y = 40;
      }

      const totalsX = 360;
      const drawTotalRow = (label: string, val: string, bold = false) => {
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(bold ? 10 : 9)
          .fillColor('#0f172a')
          .text(label, totalsX, y)
          .text(`INR ${val}`, 465, y, { width: 90, align: 'right' });
        y += 16;
      };

      drawTotalRow('Subtotal:', data.invoice?.subtotal || '0.00');
      if (Number(data.invoice?.discountAmount || 0) > 0) {
        drawTotalRow('Discount:', `-${data.invoice?.discountAmount}`);
      }
      drawTotalRow('Taxable Amount:', data.invoice?.taxableAmount || '0.00');
      drawTotalRow('CGST:', data.invoice?.cgstAmount || '0.00');
      drawTotalRow('SGST:', data.invoice?.sgstAmount || '0.00');
      if (Number(data.invoice?.igstAmount || 0) > 0) {
        drawTotalRow('IGST:', data.invoice?.igstAmount || '0.00');
      }
      drawTotalRow('Grand Total:', data.invoice?.grandTotal || '0.00', true);
      drawTotalRow('Paid Amount:', data.invoice?.paidAmount || '0.00');
      drawTotalRow('Balance Due:', data.invoice?.balanceDue || '0.00', true);

      // Payment history
      const payments = data.invoice?.payments || [];
      if (payments.length > 0) {
        y += 12;
        if (y > 700) {
          doc.addPage();
          y = 40;
        }
        doc.font('Helvetica-Bold').fontSize(10).text('Payment Receipts:', 40, y);
        y += 16;
        payments.forEach((p) => {
          if (y > 735) {
            doc.addPage();
            y = 40;
          }
          const paidDateStr = formatDateIso(p.paidAt, 'N/A');
          doc
            .font('Helvetica')
            .fontSize(9)
            .fillColor('#334155')
            .text(
              `${p.receiptNumber || 'RCPT'} | ${paidDateStr} | ${p.mode || 'CASH'}${p.referenceNumber ? ' (' + p.referenceNumber + ')' : ''} | INR ${p.amount || '0.00'}`,
              40,
              y
            );
          y += 14;
        });
      }

      doc
        .fillColor('#64748b')
        .font('Helvetica')
        .fontSize(8)
        .text('This is a computer-generated GST invoice/receipt.', 40, 760, { align: 'center', width: 515 });
    });
  } catch (err) {
    logger.error({ err, invoiceNumber: data.invoice?.invoiceNumber }, 'Invoice PDF generation failed');
    throw new PdfGenerationError(
      err instanceof Error ? `Failed to generate invoice PDF: ${err.message}` : 'Failed to generate invoice PDF'
    );
  }
}

function moneyToFixed(value: { toFixed: (digits?: number) => string } | string | number | null | undefined): string {
  if (value && typeof value === 'object' && typeof value.toFixed === 'function') {
    return value.toFixed(2);
  }
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? num.toFixed(2) : '0.00';
}

export async function buildInvoicePdfFromRecord(invoice: {
  invoiceNumber: string;
  invoiceDate: Date;
  status: string;
  subtotal: { toFixed: (digits?: number) => string };
  discountAmount: { toFixed: (digits?: number) => string };
  taxableAmount: { toFixed: (digits?: number) => string };
  cgstAmount: { toFixed: (digits?: number) => string };
  sgstAmount: { toFixed: (digits?: number) => string };
  igstAmount: { toFixed: (digits?: number) => string };
  totalTaxAmount: { toFixed: (digits?: number) => string };
  grandTotal: { toFixed: (digits?: number) => string };
  paidAmount: { toFixed: (digits?: number) => string };
  balanceDue: { toFixed: (digits?: number) => string };
  clinic: InvoicePdfData['clinic'];
  patient: InvoicePdfData['patient'];
  doctor?: { user?: { fullName?: string | null } | null } | null;
  items: Array<{
    description: string;
    hsnSacCode?: string | null;
    quantity: number;
    unitPrice: { toFixed: (digits?: number) => string };
    gstRatePercent: { toFixed: (digits?: number) => string };
    taxAmount: { toFixed: (digits?: number) => string };
    lineTotal: { toFixed: (digits?: number) => string };
  }>;
  payments: Array<{
    receiptNumber: string;
    paidAt: Date;
    mode: string;
    amount: { toFixed: (digits?: number) => string };
    referenceNumber?: string | null;
  }>;
}): Promise<Buffer> {
  return generateInvoicePdf({
    clinic: invoice.clinic,
    patient: {
      patientCode: invoice.patient.patientCode,
      fullName: invoice.patient.fullName,
      phone: invoice.patient.phone,
      address: invoice.patient.address,
    },
    doctorName: invoice.doctor?.user?.fullName ?? null,
    invoice: {
      invoiceNumber: invoice.invoiceNumber,
      invoiceDate: invoice.invoiceDate,
      status: invoice.status,
      subtotal: moneyToFixed(invoice.subtotal),
      discountAmount: moneyToFixed(invoice.discountAmount),
      taxableAmount: moneyToFixed(invoice.taxableAmount),
      cgstAmount: moneyToFixed(invoice.cgstAmount),
      sgstAmount: moneyToFixed(invoice.sgstAmount),
      igstAmount: moneyToFixed(invoice.igstAmount),
      totalTaxAmount: moneyToFixed(invoice.totalTaxAmount),
      grandTotal: moneyToFixed(invoice.grandTotal),
      paidAmount: moneyToFixed(invoice.paidAmount),
      balanceDue: moneyToFixed(invoice.balanceDue),
      items: invoice.items.map((item) => ({
        description: item.description,
        hsnSacCode: item.hsnSacCode,
        quantity: item.quantity,
        unitPrice: moneyToFixed(item.unitPrice),
        gstRatePercent: moneyToFixed(item.gstRatePercent),
        taxAmount: moneyToFixed(item.taxAmount),
        lineTotal: moneyToFixed(item.lineTotal),
      })),
      payments: invoice.payments.map((p) => ({
        receiptNumber: p.receiptNumber,
        paidAt: p.paidAt,
        mode: p.mode,
        amount: moneyToFixed(p.amount),
        referenceNumber: p.referenceNumber,
      })),
    },
  });
}
