/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import Groq from "groq-sdk";
import { IELTSPart, IELTSScore, ExamRound } from "../types";

let groqClient: Groq | null = null;

function getGroq() {
  if (!groqClient) {
    const apiKey = import.meta.env.VITE_GROQ_API_KEY;

    if (!apiKey) {
      throw new Error(
        "VITE_GROQ_API_KEY is missing. Add it inside your .env file."
      );
    }

    groqClient = new Groq({
      apiKey,
      dangerouslyAllowBrowser: true,
    });
  }

  return groqClient;
}

const SYSTEM_PROMPT = `
You are a professional IELTS Speaking Examiner with 20 years of experience.

Your tone is:
- Formal
- Encouraging
- Neutral

Your goals:
1. Conduct a realistic IELTS Speaking test.
2. Ask follow-up questions in Part 1 and Part 3.
3. Provide a Cue Card for Part 2.
4. Evaluate the user's performance using strict IELTS standards.

IELTS Speaking Structure:
- Part 1: Introduction and interview
- Part 2: Cue Card / Long Turn
- Part 3: Discussion

When generating questions:
- Return ONLY the question text.

When evaluating:
- Return ONLY valid JSON.
`;

const MODEL = "llama-3.3-70b-versatile";

/* =========================================================
   GENERATE QUESTION
========================================================= */

export async function generateQuestion(
  part: IELTSPart,
  history: ExamRound[],
  targetScore: number,
  promptSuffix: string = ""
): Promise<string> {
  const historyText = history
    .map((r) => `Q: ${r.question}\nA: ${r.transcript}`)
    .join("\n\n");

  const prompt = `
Based on the following IELTS speaking history, generate the next ${part} question.

Target IELTS Band:
${targetScore}

${promptSuffix ? `Context: ${promptSuffix}` : ""}

History:
${historyText || "No history yet."}

Generate ONE concise IELTS examiner question only.
`;

  try {
    const completion = await getGroq().chat.completions.create({
      model: MODEL,
      temperature: 0.7,
      max_tokens: 120,
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: prompt,
        },
      ],
    });

    return (
      completion.choices[0]?.message?.content?.trim() ||
      "Could you tell me more about that?"
    );
  } catch (error) {
    console.error("Question generation error:", error);
    return "Could you tell me more about that?";
  }
}

/* =========================================================
   GENERATE CUE CARD
========================================================= */

export async function generateCueCard(
  targetScore: number
): Promise<string> {
  const prompt = `
Generate a realistic IELTS Speaking Part 2 cue card.

Target IELTS Band:
${targetScore}

Include:
- Main topic
- 3-4 bullet points

Format clearly in Markdown.
`;

  try {
    const completion = await getGroq().chat.completions.create({
      model: MODEL,
      temperature: 0.8,
      max_tokens: 300,
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: prompt,
        },
      ],
    });

    return (
      completion.choices[0]?.message?.content?.trim() ||
      "Describe a memorable journey you have taken."
    );
  } catch (error) {
    console.error("Cue card generation error:", error);

    return `
# Describe a memorable journey

You should say:
- where you went
- who you went with
- what happened during the journey
- and explain why it was memorable
`;
  }
}

/* =========================================================
   EVALUATE EXAM
========================================================= */

export async function evaluateExam(
  rounds: ExamRound[],
  targetScore: number
): Promise<IELTSScore> {
  const transcript = rounds
    .map(
      (r) =>
        `[${r.part}] Q: ${r.question}\nA: ${r.transcript}`
    )
    .join("\n\n");

  const prompt = `
Perform a complete IELTS Speaking evaluation.

Target Band:
${targetScore}

Transcript:
${transcript}

Evaluate:
1. Fluency and Coherence
2. Lexical Resource
3. Grammar
4. Pronunciation

Return ONLY valid JSON.

JSON format:
{
  "overall": number,
  "fluency": number,
  "lexical": number,
  "grammar": number,
  "pronunciation": number,
  "feedback": string,
  "pronunciationFeedback": string
}
`;

  try {
    const completion = await getGroq().chat.completions.create({
      model: MODEL,
      temperature: 0.3,
      max_tokens: 800,
      messages: [
        {
          role: "system",
          content: SYSTEM_PROMPT,
        },
        {
          role: "user",
          content: prompt,
        },
      ],
    });

    const responseText =
      completion.choices[0]?.message?.content || "";

    // Extract JSON safely
    const jsonMatch = responseText.match(/\{[\s\S]*\}/);

    if (!jsonMatch) {
      throw new Error("Invalid JSON response");
    }

    return JSON.parse(jsonMatch[0]);
  } catch (error) {
    console.error("Evaluation error:", error);

    // fallback response
    return {
      overall: 6.5,
      fluency: 6.5,
      lexical: 6.5,
      grammar: 6.5,
      pronunciation: 6.5,
      feedback:
        "The evaluation system encountered an issue. Please try again.",
      pronunciationFeedback:
        "Pronunciation analysis unavailable.",
    };
  }
}