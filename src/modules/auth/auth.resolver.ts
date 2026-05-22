import { Resolver, Mutation, Args, Context } from '@nestjs/graphql';
import { AuthService } from './auth.service';
import { CreateUserInput } from '../user/dto/create-user.input';
import { Request, Response } from 'express';

@Resolver('Auth')
export class AuthResolver {
  constructor(private readonly authService: AuthService) {}

  @Mutation(() => String)
  async register(
    @Args('input') input: CreateUserInput,
    @Context() context: { req: Request; res: Response },
  ): Promise<string> {
    const tokenPair = await this.authService.register(input);
    context.res.cookie('session', tokenPair.session, { httpOnly: true });
    return tokenPair.access;
  }

  @Mutation(() => String)
  async login(
    @Args('email') email: string,
    @Args('password') password: string,
    @Context() context: { req: Request; res: Response },
  ): Promise<string> {
    const tokenPair = await this.authService.login(email, password);
    context.res.cookie('session', tokenPair.session, { httpOnly: true });
    return tokenPair.access;
  }

  @Mutation(() => String)
  async refresh(
    @Context() context: { req: Request; res: Response },
  ): Promise<string> {
    const cookies = context.req.cookies.session;
    const tokenPair = await this.authService.refresh(cookies);
    context.res.cookie('session', tokenPair.session, { httpOnly: true });
    return tokenPair.access;
  }

  @Mutation(() => Boolean)
  logout(@Context() context: { req: Request; res: Response }): boolean {
    context.res.clearCookie('session');
    return true;
  }
}
