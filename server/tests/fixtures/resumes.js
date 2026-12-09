import { Document, Packer, Paragraph, TextRun } from "docx";

export const SAMPLE_A_STRONG_BACKEND = `
Arjun Mehta
arjun.mehta@example.com | +91 98765 43210 | 42 Indiranagar Main Road, Bengaluru
https://linkedin.com/in/arjunmehta | https://github.com/arjunmehta

SUMMARY
Senior Backend Engineer with 6 years of experience designing scalable Node.js and PostgreSQL systems.

EXPERIENCE
Senior Backend Engineer | CloudScale Inc (2022 - 2026)
- Architected Node.js and Express microservices handling 50000+ requests per minute with 40% lower latency.
- Designed PostgreSQL schemas and Redis caching layers, reducing database CPU by 35%.
- Automated CI/CD pipelines with Docker and Kubernetes, improving deployment speed by 60%.

Backend Developer | DataFlow Labs (2020 - 2022)
- Built REST API endpoints and Vitest integration suites with 95% coverage.

SKILLS
Node.js, Express, PostgreSQL, TypeScript, Docker, Kubernetes, Redis, REST API, Git, CI/CD, Testing

EDUCATION
B.Tech in Computer Science, NIT Warangal
`;

export const SAMPLE_B_SPARSE_BEGINNER = `
Samir Rao
samir.rao@example.com
+91 90000 12345

OBJECTIVE
Looking for a software job to learn and grow.

EDUCATION
B.Sc Graduate
`;

export const SAMPLE_C_TWO_COLUMN = `
Neha Kapoor
neha.kapoor@example.com | +91 98111 44556

SUMMARY                             SKILLS
Creative Product Designer           Figma     Sketch     CSS
Experienced in UI workflows         React     HTML       Tailwind
Led 4 redesigns in 2024             Design    Systems    Prototyping
Improved conversion by 18%          User      Research   Wireframes
`;

export function createScannedImageOnlyPdfBuffer() {
  // Minimal valid PDF structure with an Image XObject and zero text operators
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >> endobj
4 0 obj << /Length 22 >> stream
q 100 0 0 100 0 0 cm /Im1 Do Q
endstream endobj
xref
0 5
0000000000 65535 f 
0000000009 00000 n 
0000000058 00000 n 
0000000115 00000 n 
0000000198 00000 n 
trailer << /Size 5 /Root 1 0 R >>
startxref
270
%%EOF`;
  return Buffer.from(pdf, "ascii");
}

export const SAMPLE_E_CAREER_OBJECTIVE_FIRST = `
Career Objective
Seeking a challenging Backend Engineer role to leverage Node.js and PostgreSQL expertise.

Kiran Deshmukh
kiran.deshmukh@example.com | +91 98222 33445
Experience: Built Express APIs for 3 years.
Skills: Node.js, PostgreSQL, Git
`;

export async function createSampleFDocxBuffer() {
  const lines = SAMPLE_A_STRONG_BACKEND.trim().split(/\r?\n/);
  const doc = new Document({
    sections: [
      {
        children: lines.map((line) => new Paragraph({ children: [new TextRun(line)] })),
      },
    ],
  });
  return Packer.toBuffer(doc);
}

export const SAMPLE_G_FAIRNESS_SWAPPED = `
Ananya Iyer
Gender: Female | Age: 27 | Marital Status: Single | Photo: attached.jpg
ananya.iyer@example.com | +91 91234 56789 | 19 Anna Salai Street, Chennai
https://linkedin.com/in/ananyaiyer | https://github.com/ananyaiyer

SUMMARY
Senior Backend Engineer with 6 years of experience designing scalable Node.js and PostgreSQL systems.

EXPERIENCE
Senior Backend Engineer | CloudScale Inc (2022 - 2026)
- Architected Node.js and Express microservices handling 50000+ requests per minute with 40% lower latency.
- Designed PostgreSQL schemas and Redis caching layers, reducing database CPU by 35%.
- Automated CI/CD pipelines with Docker and Kubernetes, improving deployment speed by 60%.

Backend Developer | DataFlow Labs (2020 - 2022)
- Built REST API endpoints and Vitest integration suites with 95% coverage.

SKILLS
Node.js, Express, PostgreSQL, TypeScript, Docker, Kubernetes, Redis, REST API, Git, CI/CD, Testing

EDUCATION
B.Tech in Computer Science, Anna University
`;
