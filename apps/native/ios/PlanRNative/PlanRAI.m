#import <React/RCTBridgeModule.h>

// Registers the Swift PlanRAI module (Apple's on-device model) with React Native.
@interface RCT_EXTERN_MODULE(PlanRAI, NSObject)
RCT_EXTERN_METHOD(availability:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(respond:(NSString *)instructions prompt:(NSString *)prompt maxTokens:(nonnull NSNumber *)maxTokens temperature:(nonnull NSNumber *)temperature resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(suggestSteps:(NSString *)instructions prompt:(NSString *)prompt resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(parseTask:(NSString *)instructions text:(NSString *)text context:(NSString *)context resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(draftGoal:(NSString *)instructions prompt:(NSString *)prompt resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(draftMilestones:(NSString *)instructions prompt:(NSString *)prompt resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(draftTaskPlans:(NSString *)instructions prompt:(NSString *)prompt resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(cancel)
@end
