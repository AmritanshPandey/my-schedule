#import <React/RCTBridgeModule.h>
#import <React/RCTEventEmitter.h>

// Registers the Swift PlanRAssistant module (the Assistant tab's on-device conversations).
@interface RCT_EXTERN_MODULE(PlanRAssistant, RCTEventEmitter)
RCT_EXTERN_METHOD(open:(NSString *)id instructions:(NSString *)instructions context:(NSString *)context resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(ask:(NSString *)id prompt:(NSString *)prompt schema:(NSString *)schema temperature:(nonnull NSNumber *)temperature resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(close:(NSString *)id)
RCT_EXTERN_METHOD(cancel:(NSString *)id)
@end
