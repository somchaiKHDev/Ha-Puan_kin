import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { env } from '$env/dynamic/private';
import { GoogleGenAI } from '@google/genai';

export const POST: RequestHandler = async ({ request }) => {
  try {
    const formData = await request.formData();
    const imageFile = formData.get('receipt') as File;

    if (!imageFile) {
      return json({ error: 'No receipt image provided' }, { status: 400 });
    }

    const apiKey = env.GEMINI_API_KEY;

    // Provide mocked data if no API key is set yet
    if (!apiKey || apiKey === 'YOUR_GEMINI_API_KEY') {
      console.warn('GEMINI_API_KEY is not configured. Returning mock items.');
      return json({
        items: [
          { id: 1, name: "กะเพราหมูสับ + ไข่ดาว", price: 70.00, quantity: 1, sharedBy: [] },
          { id: 2, name: "ผัดผักรวมมิตร", price: 70.00, quantity: 1, sharedBy: [] },
          { id: 3, name: "ข้าวไข่พะโล้ พิเศษ", price: 60.00, quantity: 1, sharedBy: [] }
        ],
        mocked: true
      });
    }

    // Convert file to base64
    const arrayBuffer = await imageFile.arrayBuffer();
    const base64Image = Buffer.from(arrayBuffer).toString('base64');
    
    // Initialize Gemini Client
    const ai = new GoogleGenAI({ apiKey });
    
    // Prompt specifically tailored for Thai handwritten food bills
    const prompt = `นี่คือรูปภาพบิลค่าอาหาร (อาจจะเขียนด้วยมือภาษาไทย) กรุณาอ่านรายการอาหาร จำนวน และราคา 
แล้วคืนค่ามาในรูปแบบ JSON Array โดยแต่ละ object มีโครงสร้างดังนี้:
[
  {
    "name": "ชื่ออาหาร",
    "quantity": จำนวน (ตัวเลขเท่านั้น, ถ้าไม่มีจำนวนระบุให้ใส่ 1),
    "price": ราคาต่อหน่วย (ไม่ใช่ราคารวม, ตัวเลขเท่านั้น)
  }
]
ไม่ต้องมีข้อความอื่นๆ นอกเหนือจาก JSON Array เท่านั้น`;

    const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

    const modelsToTry = [
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-1.5-pro',
      'gemini-1.5-flash',
      'gemini-1.5-flash-8b'
    ];

    let response;
    let lastError;

    for (const model of modelsToTry) {
      try {
        console.log(`Trying model: ${model}...`);
        response = await ai.models.generateContent({
          model: model,
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                {
                  inlineData: {
                    data: base64Image,
                    mimeType: imageFile.type || 'image/jpeg'
                  }
                }
              ]
            }
          ],
          config: {
            responseMimeType: 'application/json',
          }
        });
        
        console.log(`Successfully generated content using model: ${model}`);
        break; // Success, exit loop
      } catch (err: any) {
        lastError = err;
        console.warn(`Attempt failed with model ${model}:`, err.message);
        
        // If it's a rate limit (429), don't try other models since the whole project is likely rate limited.
        // Instead, we throw a specific error to be caught outside.
        if (err.message?.includes('429') || err.message?.includes('RESOURCE_EXHAUSTED')) {
          const match = err.message.match(/retry in ([\d\.]+)s/);
          const delayStr = match ? Math.ceil(parseFloat(match[1])) : 60;
          throw new Error(`RATE_LIMIT:${delayStr}`);
        }
      }
    }

    if (!response) {
      console.error("All models failed. Last error:", lastError);
      throw new Error(lastError?.message || "Failed to generate content after trying all available models.");
    }

    const responseText = response.text || "[]";
    let extractedItems = [];
    
    try {
      const parsed = JSON.parse(responseText);
      extractedItems = parsed.map((item: any, index: number) => ({
        id: index + 1,
        name: item.name || `Item ${index + 1}`,
        price: parseFloat(item.price) || 0,
        quantity: parseFloat(item.quantity) || 1,
        sharedBy: []
      })).filter((item: any) => item.price > 0);
    } catch (parseError) {
      console.error('Error parsing JSON from Gemini:', responseText);
      return json({ error: 'Failed to parse extracted data' }, { status: 500 });
    }

    return json({ items: extractedItems });

  } catch (error: any) {
    console.error('Error scanning bill:', error);
    
    // Handle our custom rate limit error
    if (error.message?.startsWith('RATE_LIMIT:')) {
      const seconds = error.message.split(':')[1];
      return json({ 
        error: `ระบบจำกัดการใช้งานชั่วคราว (Rate Limit) กรุณารอประมาณ ${seconds} วินาที แล้วกดลองใหม่อีกครั้งครับ` 
      }, { status: 429 });
    }

    return json({ error: error.message || 'Failed to process receipt' }, { status: 500 });
  }
};
