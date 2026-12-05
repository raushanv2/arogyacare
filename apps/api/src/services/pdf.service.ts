import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';

export interface PrescriptionPdfData {
  clinic: {
    name: string;
    address: string;
    city: string;
    state: string;
    pincode: string;
    phone: string;
    email: string;
  };
  doctor: {
    fullName: string;
    qualification: string;
    specialization: string;
    registrationNumber: string;
  };
  patient: {
    patientCode: string;
    fullName: string;
    ageYears: number;
    gender: string;
    phone: string;
    bloodGroup: string;
    allergies: string[];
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
    prescriptionNumber: string;
    verificationCode: string;
    issuedAt: Date;
    chiefComplaints: string;
    diagnosisTags: string[];
    examinationNotes?: string | null;
    advice?: string | null;
    followUpDate?: Date | null;
    items: Array<{
      drugName: string;
      genericName?: string | null;
      strength: string;
      dosageForm: string;
      frequency: string;
      durationDays: number;
      foodInstruction: string;
      instructions?: string | null;
    }>;
  };
}

export interface InvoicePdfData {
  clinic: {
    name: string;
    address: string;
    city: string;
    state: string;
    pincode: string;
    phone: string;
    email: string;
    gstin?: string | null;
  };
  patient: {
    patientCode: string;
    fullName: string;
    phone: string;
    address?: string | null;
  };
  doctorName?: string | null;
  invoice: {
    invoiceNumber: string;
    invoiceDate: Date;
    status: string;
    subtotal: string;
    discountAmount: string;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    totalTaxAmount: string;
    grandTotal: string;
    paidAmount: string;
    balanceDue: string;
    items: Array<{
      description: string;
      hsnSacCode?: string | null;
      quantity: number;
      unitPrice: string;
      gstRatePercent: string;
      taxAmount: string;
      lineTotal: string;
    }>;
    payments: Array<{
      receiptNumber: string;
      paidAt: Date;
      mode: string;
      amount: string;
      referenceNumber?: string | null;
    }>;
  };
}

function collectPdfBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export async function generatePrescriptionPdf(data: PrescriptionPdfData): Promise<Buffer> {
  const qrPayload = JSON.stringify({
    rx: data.prescription.prescriptionNumber,
    code: data.prescription.verificationCode,
    patient: data.patient.patientCode,
    issued: data.prescription.issuedAt.toISOString(),
  });
  const qrBuffer = await QRCode.toBuffer(qrPayload, { width: 92, margin: 1 });

  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const bufferPromise = collectPdfBuffer(doc);

  // Header
  doc.fillColor('#0f172a').fontSize(18).font('Helvetica-Bold').text(data.clinic.name, 40, 38);
  doc
    .fontSize(9)
    .font('Helvetica')
    .fillColor('#475569')
    .text(
      `${data.clinic.address}, ${data.clinic.city}, ${data.clinic.state} - ${data.clinic.pincode}`,
      40,
      60
    )
    .text(`Tel: ${data.clinic.phone} | Email: ${data.clinic.email}`, 40, 73);

  doc
    .font('Helvetica-Bold')
    .fillColor('#0f766e')
    .fontSize(12)
    .text(data.doctor.fullName, 340, 38, { align: 'right', width: 215 })
    .font('Helvetica')
    .fillColor('#334155')
    .fontSize(9)
    .text(data.doctor.qualification, 340, 54, { align: 'right', width: 215 })
    .text(data.doctor.specialization, 340, 66, { align: 'right', width: 215 })
    .text(`Reg. No: ${data.doctor.registrationNumber}`, 340, 78, { align: 'right', width: 215 });

  doc.moveTo(40, 96).lineTo(555, 96).strokeColor('#cbd5e1').lineWidth(1).stroke();

  // Patient metadata box
  doc.rect(40, 106, 515, 58).fillAndStroke('#f8fafc', '#e2e8f0');
  doc
    .fillColor('#0f172a')
    .fontSize(10)
    .font('Helvetica-Bold')
    .text(`Patient: ${data.patient.fullName} (${data.patient.patientCode})`, 50, 115)
    .font('Helvetica')
    .fontSize(9)
    .text(
      `Age/Gender: ${data.patient.ageYears} yrs / ${data.patient.gender} | Blood Group: ${data.patient.bloodGroup} | Phone: ${data.patient.phone}`,
      50,
      131
    )
    .text(
      `Rx No: ${data.prescription.prescriptionNumber} | Date: ${data.prescription.issuedAt.toISOString().slice(0, 10)}`,
      50,
      146
    );

  let y = 174;

  // Allergy alert banner
  if (data.patient.allergies.length > 0) {
    doc.rect(40, y, 515, 22).fillAndStroke('#fef2f2', '#fca5a5');
    doc
      .fillColor('#b91c1c')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(`KNOWN ALLERGIES: ${data.patient.allergies.join(', ')}`, 50, y + 6);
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
      doc.font('Helvetica').text(vitalParts.join('  |  '));
      y += 18;
    }
  }

  // Clinical summary
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(10).text('Chief Complaints:', 40, y);
  doc.font('Helvetica').fontSize(9).text(data.prescription.chiefComplaints, 145, y, { width: 410 });
  y = doc.y + 8;

  if (data.prescription.diagnosisTags.length > 0) {
    doc.font('Helvetica-Bold').fontSize(10).text('Diagnosis:', 40, y);
    doc.font('Helvetica').fontSize(9).text(data.prescription.diagnosisTags.join(', '), 145, y, { width: 410 });
    y = doc.y + 8;
  }

  if (data.prescription.examinationNotes) {
    doc.font('Helvetica-Bold').fontSize(10).text('Examination:', 40, y);
    doc.font('Helvetica').fontSize(9).text(data.prescription.examinationNotes, 145, y, { width: 410 });
    y = doc.y + 10;
  }

  // Rx Table Header
  y += 4;
  doc.fillColor('#0f766e').font('Helvetica-Bold').fontSize(14).text('Rx', 40, y);
  y += 22;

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
  y += 24;

  data.prescription.items.forEach((item, index) => {
    if (y > 680) {
      doc.addPage();
      y = 40;
    }
    const rowHeight = 28;
    if (index % 2 === 1) {
      doc.rect(40, y, 515, rowHeight).fill('#f8fafc');
    }
    doc
      .fillColor('#0f172a')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(String(index + 1), 48, y + 6)
      .text(`${item.drugName} (${item.strength})`, 70, y + 5, { width: 205 })
      .font('Helvetica')
      .fillColor('#475569')
      .fontSize(8)
      .text(`${item.dosageForm}${item.genericName ? ' - ' + item.genericName : ''}`, 70, y + 16, { width: 205 })
      .fillColor('#0f172a')
      .fontSize(9)
      .text(item.frequency, 280, y + 8)
      .text(`${item.durationDays} days`, 380, y + 8)
      .text(
        `${item.foodInstruction.replace(/_/g, ' ')}${item.instructions ? '\n' + item.instructions : ''}`,
        445,
        y + 5,
        { width: 105 }
      );
    y += rowHeight;
  });

  y += 14;
  if (data.prescription.advice) {
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9).text('Advice:', 40, y);
    doc.font('Helvetica').text(data.prescription.advice, 90, y, { width: 465 });
    y = doc.y + 8;
  }

  if (data.prescription.followUpDate) {
    doc
      .fillColor('#0f766e')
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(`Follow-up Date: ${data.prescription.followUpDate.toISOString().slice(0, 10)}`, 40, y);
  }

  // Footer with QR verification code + Doctor Signature Placeholder
  const footerY = 700;
  doc.moveTo(40, footerY - 10).lineTo(555, footerY - 10).strokeColor('#e2e8f0').stroke();
  doc.image(qrBuffer, 40, footerY, { width: 76, height: 76 });
  doc
    .fillColor('#64748b')
    .font('Helvetica')
    .fontSize(8)
    .text('Scan QR to verify authenticity', 124, footerY + 12)
    .text(`Verification ID: ${data.prescription.verificationCode}`, 124, footerY + 25);

  doc
    .moveTo(395, footerY + 46)
    .lineTo(545, footerY + 46)
    .strokeColor('#334155')
    .stroke();
  doc
    .fillColor('#0f172a')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text(data.doctor.fullName, 395, footerY + 52, { width: 150, align: 'center' })
    .font('Helvetica')
    .fontSize(8)
    .fillColor('#475569')
    .text(`Authorized Signature (${data.doctor.registrationNumber})`, 395, footerY + 64, {
      width: 150,
      align: 'center',
    });

  return bufferPromise;
}

export async function generateInvoicePdf(data: InvoicePdfData): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const bufferPromise = collectPdfBuffer(doc);

  // Header
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(18).text(data.clinic.name, 40, 38);
  doc
    .font('Helvetica')
    .fontSize(9)
    .fillColor('#475569')
    .text(`${data.clinic.address}, ${data.clinic.city}, ${data.clinic.state} - ${data.clinic.pincode}`, 40, 60)
    .text(`Tel: ${data.clinic.phone} | Email: ${data.clinic.email}`, 40, 72);
  if (data.clinic.gstin) {
    doc.font('Helvetica-Bold').text(`GSTIN: ${data.clinic.gstin}`, 40, 84);
  }

  doc
    .fillColor('#0f766e')
    .font('Helvetica-Bold')
    .fontSize(15)
    .text('TAX INVOICE / RECEIPT', 340, 38, { align: 'right', width: 215 })
    .fillColor('#0f172a')
    .fontSize(9)
    .text(`Invoice No: ${data.invoice.invoiceNumber}`, 340, 60, { align: 'right', width: 215 })
    .font('Helvetica')
    .text(`Date: ${data.invoice.invoiceDate.toISOString().slice(0, 10)}`, 340, 73, { align: 'right', width: 215 })
    .text(`Status: ${data.invoice.status}`, 340, 86, { align: 'right', width: 215 });

  doc.moveTo(40, 105).lineTo(555, 105).strokeColor('#cbd5e1').stroke();

  // Bill To
  doc
    .fillColor('#0f172a')
    .font('Helvetica-Bold')
    .fontSize(10)
    .text('Bill To:', 40, 116)
    .font('Helvetica')
    .fontSize(9)
    .text(`${data.patient.fullName} (${data.patient.patientCode})`, 40, 130)
    .text(`Phone: ${data.patient.phone}`, 40, 143);
  if (data.doctorName) {
    doc.text(`Consulting Doctor: ${data.doctorName}`, 320, 130, { align: 'right', width: 235 });
  }

  // Table Header
  let y = 172;
  doc.rect(40, y, 515, 22).fill('#0f172a');
  doc
    .fillColor('#ffffff')
    .font('Helvetica-Bold')
    .fontSize(9)
    .text('Description', 48, y + 7)
    .text('SAC/HSN', 240, y + 7)
    .text('Qty', 300, y + 7)
    .text('Rate', 340, y + 7)
    .text('GST %', 405, y + 7)
    .text('Tax', 450, y + 7)
    .text('Total', 500, y + 7);
  y += 24;

  data.invoice.items.forEach((item, i) => {
    const rowH = 22;
    if (i % 2 === 1) {
      doc.rect(40, y, 515, rowH).fill('#f8fafc');
    }
    doc
      .fillColor('#0f172a')
      .font('Helvetica')
      .fontSize(9)
      .text(item.description, 48, y + 6, { width: 188 })
      .text(item.hsnSacCode || '-', 240, y + 6)
      .text(String(item.quantity), 300, y + 6)
      .text(item.unitPrice, 340, y + 6)
      .text(`${item.gstRatePercent}%`, 405, y + 6)
      .text(item.taxAmount, 450, y + 6)
      .text(item.lineTotal, 500, y + 6);
    y += rowH;
  });

  // Totals block
  y += 14;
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

  drawTotalRow('Subtotal:', data.invoice.subtotal);
  if (Number(data.invoice.discountAmount) > 0) {
    drawTotalRow('Discount:', `-${data.invoice.discountAmount}`);
  }
  drawTotalRow('Taxable Amount:', data.invoice.taxableAmount);
  drawTotalRow('CGST:', data.invoice.cgstAmount);
  drawTotalRow('SGST:', data.invoice.sgstAmount);
  if (Number(data.invoice.igstAmount) > 0) {
    drawTotalRow('IGST:', data.invoice.igstAmount);
  }
  drawTotalRow('Grand Total:', data.invoice.grandTotal, true);
  drawTotalRow('Paid Amount:', data.invoice.paidAmount);
  drawTotalRow('Balance Due:', data.invoice.balanceDue, true);

  // Payment history
  if (data.invoice.payments.length > 0) {
    y += 12;
    doc.font('Helvetica-Bold').fontSize(10).text('Payment Receipts:', 40, y);
    y += 16;
    data.invoice.payments.forEach((p) => {
      doc
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#334155')
        .text(
          `${p.receiptNumber} | ${p.paidAt.toISOString().slice(0, 10)} | ${p.mode}${p.referenceNumber ? ' (' + p.referenceNumber + ')' : ''} | INR ${p.amount}`,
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

  return bufferPromise;
}
