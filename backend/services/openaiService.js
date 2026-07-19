const { OpenAI } = require('openai');
const config = require('../config/config');
const { getTemplates } = require('./promptTemplates');

const openai = new OpenAI({
  apiKey: config.openai.apiKey || 'dummy-key-if-not-set',
});

// A list of marketing style modifiers to introduce dynamic variation in output
const MARKETING_STYLES = [
  'conversational (friendly tone, like speaking to a helpful neighbor)',
  'urgency & FOMO (focus on limited time, stock running low, exclusive weekend deal)',
  'benefit-oriented (highlighting the product savings, high quality, and value for family)',
  'direct & crisp (short, clear, bold statements, straight to the point)',
  'festive/celebratory (joyful, energetic, linking to local celebration and family gathering)',
  'problem-solver (addressing a daily pain point of Tier 2/3 households)'
];

/**
 * Generate campaign messages using OpenAI Chat Completions with dynamic parameters (uniqueness + randomization)
 * @param {string} brief - The campaign brief text
 * @param {string} language - The target language
 * @param {string} campaignType - The type of campaign ('offer' or 'product_launch')
 * @param {object} [options] - Optional configurations
 * @param {number} [options.count=3] - Number of unique variants to return
 * @returns {Promise<Array>} List of generated campaign message variants
 */
async function generateCampaignMessages(brief, language, campaignType, options = {}) {
  if (!brief || typeof brief !== 'string' || brief.trim() === '') {
    throw new Error('Campaign brief must be a non-empty string.');
  }
  if (!language || typeof language !== 'string' || language.trim() === '') {
    throw new Error('Target language must be a non-empty string.');
  }

  const count = options.count || 3; // Default to generating 3 variants

  // Get corresponding prompts
  const templates = getTemplates(campaignType);

  // 1. Randomize Prompt Parameters:
  // Randomly pick a style modifier to inject diversity into prompt context
  const randomStyle = MARKETING_STYLES[Math.floor(Math.random() * MARKETING_STYLES.length)];

  // Randomize temperature slightly (e.g. between 0.65 and 0.85) to ensure variance across different calls
  const randomizedTemp = parseFloat((0.65 + Math.random() * 0.20).toFixed(2));

  try {
    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini', // Cost-effective model with strong multi-lingual support
      messages: [
        { role: 'system', content: templates.systemPrompt(count) },
        { role: 'user', content: templates.userPrompt(brief.trim(), language.trim(), randomStyle, count) }
      ],
      response_format: { type: 'json_object' },
      temperature: randomizedTemp,
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('Empty response content received from OpenAI API.');
    }

    // Safely parse JSON
    let parsedData;
    try {
      parsedData = JSON.parse(content);
    } catch (parseError) {
      throw new Error(`Failed to parse AI response as JSON: ${parseError.message}. Content: ${content}`);
    }

    if (!parsedData.variants || !Array.isArray(parsedData.variants)) {
      throw new Error('AI response structure is missing the "variants" array.');
    }

    // 2. Aggregate and Return Unique Variants:
    // Filter and deduplicate variants to ensure strictly unique outputs
    const seenTexts = new Set();
    const uniqueVariants = [];

    parsedData.variants.forEach((v, index) => {
      if (v.text && typeof v.text === 'string' && v.text.trim() !== '') {
        const cleanedText = v.text.trim();
        // Normalize text slightly to detect near-duplicates (stripping punctuation/whitespace/casing)
        const normalizedText = cleanedText.toLowerCase().replace(/[\s\p{P}]/gu, '');
        
        if (!seenTexts.has(normalizedText)) {
          seenTexts.add(normalizedText);
          uniqueVariants.push({
            variantId: uniqueVariants.length + 1,
            text: cleanedText
          });
        }
      }
    });

    // Fallback: If we ended up with fewer than 2 unique variants due to aggressive deduplication,
    // we bypass normalization and return all non-empty strings.
    if (uniqueVariants.length < 2) {
      console.warn(`Deduplication was too aggressive (${uniqueVariants.length} unique variants). Falling back to basic list.`);
      const fallbackList = parsedData.variants
        .filter(v => v.text && typeof v.text === 'string' && v.text.trim() !== '')
        .map((v, index) => ({
          variantId: index + 1,
          text: v.text.trim()
        }));
      return fallbackList;
    }

    return uniqueVariants;
  } catch (error) {
    console.error('Error generating campaign messages via OpenAI:', error.message);
    throw error;
  }
}

module.exports = {
  generateCampaignMessages,
  openai,
  MARKETING_STYLES
};
