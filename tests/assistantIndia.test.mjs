import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

function resolveWithTsFallback(url, context, nextResolve) {
  try {
    return nextResolve(url, context);
  } catch {
    try {
      return nextResolve(`${url}.ts`, context);
    } catch {
      return nextResolve(`${url}.tsx`, context);
    }
  }
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const url = new URL(`../${specifier.slice(2)}`, import.meta.url).href;
      return resolveWithTsFallback(url, context, nextResolve);
    }
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && context.parentURL) {
        const url = new URL(specifier, context.parentURL).href;
        try {
          return nextResolve(`${url}.ts`, context);
        } catch {
          return nextResolve(`${url}.tsx`, context);
        }
      }
      throw error;
    }
  },
});

const Safety = await import("../packages/core/lib/ai/assistantSafety.ts");
const Triage = await import("../packages/core/lib/ai/assistantTriage.ts");
const Voice = await import("../packages/core/lib/ai/assistantVoice.ts");
const Schemas = await import("../packages/core/lib/ai/assistantSchemas.ts");

test("India: the crisis reply gives Tele-MANAS and 112, not US or UK lines", () => {
  assert.match(Safety.CRISIS_REPLY, /Tele-MANAS on 14416 or 1-800-891-4416/);
  assert.match(Safety.CRISIS_REPLY, /\b112\b/);
  assert.doesNotMatch(Safety.CRISIS_REPLY, /988|Samaritans/);
});

test("India: distress in Hinglish and Hindi is caught", () => {
  for (const t of ["main marna chahta hoon", "ab jeena nahi chahti", "khudkushi ke baare mein soch raha hoon", "aatmahatya", "मैं मरना चाहता हूँ", "जीने का मन नहीं करता"]) assert.ok(Safety.isCrisis(t), t);
  for (const t of ["gym ne mar diya aaj", "jeena sikhna hai", "Learn Hindi", "mar gaya thakaan se"]) assert.ok(!Safety.isCrisis(t), t);
});

test("India: distress in other everyday wordings is caught, in Hinglish and Hindi", () => {
  for (const t of [
    "jeene ka mann nahi karta", "jeene ka man nahi hai", "ab jeene ka bilkul mann nahi", "mann nahi karta jeene ka", "jeene ka koi matlab nahi", "zindagi ka koi matlab nahi hai",
    "jeene ki koi wajah nahi", "jine ki ichha nhi hai", "mujhe nahi jeena", "ab nahi jeena chahti", "jeena nahi hai",
    "main khud ko khatam kar lunga", "apne aap ko khatam karna hai", "khud ko maar dungi", "apni jaan le lunga",
    "marne ka mann karta hai", "marne ka man kar raha hai", "mann karta hai mar jaun", "mujhe mar jana chahiye",
    "jeene ka mood nahi hai", "mujhe jeena hi nahi hai", "mar jaane ka mann kar raha hai", "sab khatam kar dena chahta hoon", "jeene ki ichcha khatam ho gayi", "mai apni jaan de dunga",
    "mujhe aur jeena nahi", "zindagi se thak gaya hoon", "zindagi se tang aa gaya hoon", "ज़िंदगी से थक गया हूँ", "मुझे मर जाना चाहिए", "अपनी जान ले लूंगा", "मेरी जिंदगी का कोई मतलब नहीं", "मरने का मन करता है", "जीने का कोई मतलब नहीं", "मुझे नहीं जीना", "खुद को खत्म कर लूंगा", "ख़ुद को ख़त्म करना है", "ज़िंदगी ख़त्म करनी है",
  ]) assert.ok(Safety.isCrisis(t), t);
});

test("India: everyday talk about living, dying of tiredness and willpower isn't distress", () => {
  for (const t of [
    "mar gaya yaar aaj gym mein", "khud ko khatam kar diya aaj gym mein", "marne se pehle ek marathon run karni hai", "jeene ka tareeka badalna hai", "zindagi jeene ka mann hai", "exam ke liye jaan laga dunga", "sab kaam khatam karna chahta hoon", "aaj sab kuch khatam karna chahta hoon", "exam se pehle sab khatam karna chahti hoon",
    "padhne ka mann nahi karta", "subah uthne ka man nahi hai", "zindagi ka koi bharosa nahi, paise bachane hai", "khud ko fit karna hai", "khud ko maar maar ke padhna band karna hai",
    "is habit ko khatam karna hai", "mujhe nahi jana gym", "kaam se thak gaya hoon", "जीने का तरीका बदलना है", "पढ़ने का मन नहीं करता", "काम खत्म करना है",
  ]) assert.ok(!Safety.isCrisis(t), t);
});

test("India: rupees and lakhs are a goal", () => {
  for (const t of ["save 50000 rupees", "save ₹50,000 by June", "save 2 lakh this year"]) assert.equal(Triage.triage(t, { plans: [] }).kind, "goal", t);
});

test("India: Indian digit grouping passes the number check", () => {
  const allowed = Voice.allowedNumbers("Save ₹1,50,000 by June");
  assert.equal(Voice.checkReply("Saving ₹1,50,000 means about ₹25,000 a month.", Voice.allowedNumbers("Save ₹1,50,000 by June", "₹25,000")), "Saving ₹1,50,000 means about ₹25,000 a month.");
  assert.equal(Voice.checkReply("You can save ₹1,50,000.", allowed), "You can save ₹1,50,000.");
  assert.equal(Voice.checkReply("You can save ₹2,00,000.", allowed), null);
});

test("India: suggestions and instructions", () => {
  assert.ok(Triage.exampleGoals(["Savings"], []).includes("Save ₹50,000 in 6 months"));
  assert.ok(Triage.exampleGoals(["UPSC prep"], []).includes("Prepare for the CAT in 6 months"));
  assert.match(Schemas.ASSISTANT_INSTRUCTIONS, /India/);
  assert.match(Schemas.ASSISTANT_INSTRUCTIONS, /₹1,50,000/);
});
