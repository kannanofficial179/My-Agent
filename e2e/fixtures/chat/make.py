"""Makes the test documents for the Bobo workspace tests with other programs' writers (ReportLab, python-docx, openpyxl, python-pptx, Pillow),
so Hobbay's readers are tested on files Hobbay did not write. Run: python e2e/fixtures/chat/make.py   Expected answers are in expected.json."""
import json, os
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, PageBreak, Table, Image as RImage
import docx, openpyxl, pptx
from openpyxl.styles import Font
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__)); os.chdir(HERE)
S = getSampleStyleSheet()

def pdf(name, title, parts):
    flow = [Paragraph(title, S['Title'])]
    for p in parts:
        if p == '---': flow.append(PageBreak())
        elif isinstance(p, list): flow += [Table(p, colWidths=170, hAlign='LEFT'), Spacer(1, 10)]
        elif p.startswith('# '): flow.append(Paragraph(p[2:], S['Heading2']))
        else: flow += [Paragraph(p, S['BodyText']), Spacer(1, 6)]
    SimpleDocTemplate(name, pagesize=A4, title=title).build(flow)

pdf('Project_Report_A.pdf', 'Project Lotus: Status Report A', [
    '# Overview', 'Project Lotus will replace the paper stock register at the Madurai warehouse with a barcode system. The goal is to cut stock errors from 9% to 2%.',
    'Report prepared on 3 November 2026 by the operations team.',
    '# Budget', 'The approved budget for Project Lotus is INR 480,000. Travel is expected to cost INR 45,000.',
    '---', '# Timeline', 'Installation of the scanners begins on 11 January 2027.',
    'The most important deadline is the final acceptance test, which must be completed no later than 15 March 2027.',
    'Priya Raman (Quality Lead) is responsible for completing the final acceptance test.',
    'If the acceptance test is delayed, the warehouse will continue to use the paper register and a penalty of INR 20,000 applies.',
    '# Risks', 'The main risk is late delivery of the barcode scanners from the vendor.', 'The old register will be archived for seven years.'])
pdf('Project_Report_B.pdf', 'Project Lotus: Status Report B', [
    '# Overview', 'Project Lotus will replace the paper stock register at the Madurai warehouse with a barcode system. The goal is to cut stock errors from 9% to 2%.',
    'Report prepared on 8 December 2026 by the operations team.',
    '# Budget', 'The approved budget for Project Lotus is INR 525,000. Travel is expected to cost INR 45,000.',
    '---', '# Timeline', 'Installation of the scanners begins on 11 January 2027.',
    'The most important deadline is the final acceptance test, which must be completed no later than 30 April 2027.',
    'Arun Selvam (Operations Manager) is responsible for completing the final acceptance test.',
    'If the acceptance test is delayed, the warehouse will continue to use the paper register and a penalty of INR 20,000 applies.',
    '# Risks', 'The main risk is late delivery of the barcode scanners from the vendor.',
    '# Training', 'A two-day training course for twelve warehouse staff has been added to the plan.'])

rows = [('2026-12-01', 'Equipment', 'Barcode scanners', 186000), ('2026-12-03', 'Travel', 'Site visit to Madurai', 18500), ('2026-12-05', 'Software', 'Stock software licence', 96000),
        ('2026-12-09', 'Travel', 'Vendor meeting, Chennai', 12750), ('2026-12-12', 'Training', 'Trainer fees', 40000), ('2026-12-12', 'Training', 'Trainer fees', 40000),
        ('2026-12-15', 'Equipment', 'Label printers', 54000), ('2026-12-18', 'Travel', 'Taxi', 6250), ('2026-12-20', 'Supplies', 'Barcode labels', None), ('2026-12-22', 'Supplies', 'Printer ribbon', 4300)]
from datetime import date
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Expenses'; ws.append(['Date', 'Category', 'Description', 'Amount (INR)'])
for c in ws[1]: c.font = Font(bold=True)
for d, *r in rows: ws.append([date.fromisoformat(d), *r])
ws.append(['Total', None, None, '=SUM(D2:D11)'])
s2 = wb.create_sheet('Summary'); s2.append(['Category', 'Budget', 'Spent'])
for i, (c, b) in enumerate([('Equipment', 250000), ('Travel', 45000), ('Software', 100000), ('Training', 80000), ('Supplies', 10000)]): s2.append([c, b, f'=SUMIF(Expenses!B2:B11,"{c}",Expenses!D2:D11)'])
wb.save('Expense_Data.xlsx')

d = docx.Document(); d.add_heading('Library Move Plan', 0); d.add_heading('Purpose', 1); d.add_paragraph('The town library will move from Hill Street to the new Lakeside building.')
d.add_heading('Schedule', 1); d.add_paragraph('Books must be packed by 20 June 2027.'); d.add_paragraph('Meena Iyer is responsible for the packing.')
t = d.add_table(rows=1, cols=3); t.rows[0].cells[0].text, t.rows[0].cells[1].text, t.rows[0].cells[2].text = 'Room', 'Shelves', 'Boxes'
for r in [('Children', '14', '120'), ('History', '22', '310')]:
    c = t.add_row().cells
    for i, v in enumerate(r): c[i].text = v
d.add_heading('Contact', 1); d.add_paragraph('Questions go to the front desk at extension 204.'); d.save('Library_Plan.docx')

p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = 'Solar Pilot'; s.placeholders[1].text = 'Twelve roofs were fitted in Salem\nOutput reached 41 MWh in October'; p.save('Solar_Pilot.pptx')
open('Sales.csv', 'w', encoding='utf8', newline='').write('Region,Product,Units,Revenue\r\nNorth,Kettle,12,14400\r\nSouth,Kettle,7,8400\r\nNorth,"Lamp, desk",20,11000\r\nEast,Fan,,\r\nSouth,Fan,9,16200\r\n')
open('Garden_Notes.txt', 'w', encoding='utf8').write('Garden notes\n\nThe roses must be pruned by 5 February 2027.\nWater the ferns twice a week.\n')

font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 44)
im = Image.new('RGB', (1100, 420), 'white'); g = ImageDraw.Draw(im)
for i, l in enumerate(['CITY PARKING RECEIPT', 'Vehicle TN 58 AB 4321', 'Paid 160 rupees', 'Valid until 9 May 2027']): g.text((60, 50 + i * 80), l, font=font, fill='black')
im.save('Parking_Receipt.png')
import random; random.seed(4); im2 = Image.new('RGB', (500, 300)); im2.putdata([tuple(random.randrange(90, 170) for _ in range(3)) for _ in range(150000)]); im2.save('No_Text.png')
scan = Image.new('RGB', (1240, 700), 'white'); g = ImageDraw.Draw(scan); f2 = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 48)
for i, l in enumerate(['Water Supply Notice', 'Supply will stop on 14 August 2027', 'Contact the Anna Nagar office']): g.text((80, 80 + i * 110), l, font=f2, fill='black')
scan.save('_scan.png'); SimpleDocTemplate('Scanned_Notice.pdf', pagesize=A4).build([RImage('_scan.png', width=450, height=254)]); os.remove('_scan.png')

open('Broken.pdf', 'wb').write(open('Project_Report_A.pdf', 'rb').read()[:900]); open('Broken.docx', 'wb').write(open('Library_Plan.docx', 'rb').read()[:3000]); open('Program.exe', 'wb').write(b'MZ' + bytes(200))
json.dump({'reportA': {'deadline': '15 March 2027', 'page': 2, 'responsible': 'Priya Raman', 'budget': 480000}, 'reportB': {'deadline': '30 April 2027', 'page': 2, 'responsible': 'Arun Selvam', 'budget': 525000, 'added': 'training course', 'removed': 'archived for seven years'},
  'expenses': {'total': 457800, 'highest': 'Equipment', 'highestAmount': 240000, 'travel': 37500, 'training': 80000, 'software': 96000, 'supplies': 4300, 'duplicateRows': [6, 7], 'blankAmountRow': 10}}, open('expected.json', 'w'), indent=1)
