import { describe, expect, it } from "vitest";
import { cumulativeTermAverage, finalSubjectMark, percentage, promotionReadiness, subjectCassMean, symbolForPercent } from "./engine";

describe("CASS grading engine",()=>{
 it("maps standardized percentage bands",()=>{expect([39.99,40,50,60,70,80,100].map(symbolForPercent)).toEqual(["U","E","D","C","B","A","A"]);});
 it("rejects invalid raw marks and maximums",()=>{expect(()=>percentage({raw_score:-1,max_score:10})).toThrow(RangeError);expect(()=>percentage({raw_score:11,max_score:10})).toThrow(RangeError);expect(()=>percentage({raw_score:0,max_score:0})).toThrow(RangeError);});
 it("uses weighted CASS tasks and phase-specific exam rollups",()=>{expect(subjectCassMean([{category:"Class Activity",raw_score:8,max_score:10},{category:"Topic Test",raw_score:45,max_score:50}])).toBeCloseTo(88.333,2);expect(finalSubjectMark(4,80,60)).toBe(68);expect(finalSubjectMark(8,80,60)).toBe(70);expect(cumulativeTermAverage([70,80,null])).toBe(75);});
 it("requires 50% readiness at transition grades without a condonation buffer",()=>{for(const grade of [1,4,8,10]){expect(promotionReadiness(grade,50)).toBe("On Track");expect(promotionReadiness(grade,49.99)).toBe("Borderline Review");expect(promotionReadiness(grade,39.99)).toBe("At Risk");}});
});
