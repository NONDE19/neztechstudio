export function parseGeminiJsonResponse<T>(
  text: string | undefined,
  description: string
): T {
  const content = text?.trim();

  if (!content) {
    throw new Error(`Gemini returned no ${description} content. Please try again.`);
  }

  try {
    return JSON.parse(content) as T;
  } catch {
    throw new Error(`Gemini returned invalid ${description} JSON. Please try again.`);
  }
}
