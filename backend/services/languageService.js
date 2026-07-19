const { openai } = require('./openaiService');
const config = require('../config/config');

/**
 * Detect the language of a given text message.
 * Supports English, Hindi, Tamil, and Telugu.
 * Uses OpenAI Chat Completion if API key is configured,
 * otherwise falls back to a high-accuracy Unicode script heuristic classifier.
 * 
 * @param {string} text - The input message text
 * @returns {Promise<string>} The detected language name (e.g. 'Hindi', 'Tamil', 'Telugu', 'English')
 */
async function detectLanguage(text) {
  if (!text || typeof text !== 'string' || text.trim() === '') {
    return 'Unknown';
  }

  const cleanedText = text.trim();

  // Check if we should use OpenAI API
  const apiKey = config.openai.apiKey;
  const isDummyKey = !apiKey || apiKey.startsWith('your_openai_api_key');

  if (!isDummyKey) {
    try {
      const response = await openai.chat.completions.create({
        model: 'gpt-4o-mini',
        messages: [
          {
            role: 'system',
            content: 'You are an expert multi-lingual language detection agent. Classify the input text into exactly one of these languages: "Hindi", "Tamil", "Telugu", "English", or "Unknown". Respond ONLY with a valid JSON object matching this schema: { "language": "LanguageName" }.'
          },
          {
            role: 'user',
            content: cleanedText
          }
        ],
        response_format: { type: 'json_object' },
        temperature: 0,
      });

      const content = response.choices[0]?.message?.content;
      if (content) {
        const parsed = JSON.parse(content);
        if (parsed.language) {
          const lang = parsed.language.trim();
          // Normalize and validate response
          const validLanguages = ['Hindi', 'Tamil', 'Telugu', 'English'];
          const matched = validLanguages.find(l => l.toLowerCase() === lang.toLowerCase());
          if (matched) {
            return matched;
          }
        }
      }
    } catch (err) {
      console.warn(`[LANGUAGE DETECTION WARNING]: OpenAI API failed: ${err.message}. Falling back to heuristic classifier.`);
    }
  }

  // Heuristic Fallback Classifier
  // Unicode Ranges:
  // - Devanagari (Hindi): \u0900-\u097F
  // - Tamil: \u0B80-\u0BFF
  // - Telugu: \u0C00-\u0C7F
  const devanagariCount = (cleanedText.match(/[\u0900-\u097F]/g) || []).length;
  const tamilCount = (cleanedText.match(/[\u0B80-\u0BFF]/g) || []).length;
  const teluguCount = (cleanedText.match(/[\u0C00-\u0C7F]/g) || []).length;
  const latinCount = (cleanedText.match(/[a-zA-Z]/g) || []).length;

  const maxCount = Math.max(devanagariCount, tamilCount, teluguCount, latinCount);

  if (maxCount === 0) {
    return 'English'; // Default fallback
  }

  if (maxCount === devanagariCount) return 'Hindi';
  if (maxCount === tamilCount) return 'Tamil';
  if (maxCount === teluguCount) return 'Telugu';
  return 'English';
}

module.exports = {
  detectLanguage
};
